begin;

-- Customers can report a listing that is wrong or already sold, and rate a
-- viewing once the advisor has closed it. Only the functions below touch these
-- tables; staff read them through the admin function.
create table if not exists public.property_reports (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.property_products(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('Sold','WrongPrice','WrongInfo','WrongPhotos','Duplicate','Other')),
  note text not null default '' check (char_length(note)<=500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null
);
create unique index if not exists property_reports_open_idx
  on public.property_reports(property_id,user_id) where resolved_at is null;
create index if not exists property_reports_list_idx on public.property_reports(created_at desc,id);
create index if not exists property_reports_user_idx on public.property_reports(user_id,created_at desc);
create index if not exists property_reports_resolver_idx
  on public.property_reports(resolved_by) where resolved_by is not null;
alter table public.property_reports enable row level security;
revoke all on public.property_reports from public,anon,authenticated;

create table if not exists public.appointment_reviews (
  appointment_id uuid primary key references public.appointments(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment)<=1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists appointment_reviews_list_idx on public.appointment_reviews(created_at desc,appointment_id);
create index if not exists appointment_reviews_user_idx on public.appointment_reviews(user_id) where user_id is not null;
alter table public.appointment_reviews enable row level security;
revoke all on public.appointment_reviews from public,anon,authenticated;

create or replace function public.pose_report_property(p_property uuid,p_reason text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=pose_private.require_customer();
  v_note text:=btrim(coalesce(p_note,''));
  v_id uuid;
begin
  if p_property is null or p_reason is null
    or p_reason not in ('Sold','WrongPrice','WrongInfo','WrongPhotos','Duplicate','Other')
    or char_length(v_note)>500 or (p_reason='Other' and char_length(v_note)<5) then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  if not exists(select 1 from public.property_public_catalog v where v.id=p_property) then
    raise exception 'NOT_FOUND' using errcode='P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,7));
  -- Sending again while the first report is open only updates it.
  update public.property_reports r set reason=p_reason,note=v_note
    where r.property_id=p_property and r.user_id=uid and r.resolved_at is null
    returning r.id into v_id;
  if v_id is null then
    if (select count(*) from public.property_reports r
        where r.user_id=uid and r.created_at>now()-interval '1 day')>=10 then
      raise exception 'REPORT_LIMIT' using errcode='53300';
    end if;
    insert into public.property_reports(property_id,user_id,reason,note)
      values(p_property,uid,p_reason,v_note) returning id into v_id;
  end if;
  return jsonb_build_object('id',v_id);
end $$;

create or replace function public.pose_review_appointment(p_id uuid,p_rating integer,p_comment text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=pose_private.require_customer();
  v_comment text:=btrim(coalesce(p_comment,''));
  v_status text;
begin
  if p_id is null or p_rating is null or p_rating not between 1 and 5 or char_length(v_comment)>1000 then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  select a.status into v_status from public.appointments a
    join public.customers c on c.id=a.customer_id
    where a.id=p_id and c.auth_user_id=uid for share of a;
  if not found then
    raise exception 'NOT_FOUND' using errcode='P0002';
  end if;
  if v_status is distinct from 'COMPLETED' then
    raise exception 'NOT_REVIEWABLE' using errcode='P0003';
  end if;
  insert into public.appointment_reviews as r(appointment_id,user_id,rating,comment)
    values(p_id,uid,p_rating,v_comment)
  on conflict(appointment_id) do update
    set rating=excluded.rating,comment=excluded.comment,updated_at=now();
  return public.pose_customer_appointment_detail(p_id);
end $$;

-- Same reply as before, plus the advisor's work number while the visit is still
-- open, and the customer's own review.
create or replace function public.pose_customer_appointment_detail(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=pose_private.require_customer(); result jsonb;
begin
  select jsonb_build_object(
    'id',a.id,'starts_at',a.appointment_time,'ends_at',a.ends_at,
    'status',a.status,'notes',a.notes,'cancel_reason',a.cancel_reason,
    'sales_name',u.full_name,
    'sales_phone',case when a.status in ('SCHEDULED','CONFIRMED') and u.account_status='active'
      then nullif(btrim(u.contact_phone),'') end,
    'review',case when r.appointment_id is null then null
      else jsonb_build_object('rating',r.rating,'comment',r.comment) end,
    'property',case when p.id is null then null
    else jsonb_build_object('id',p.id,'name',p.name,'thumbnail_id',(
      select m.id from public.property_media m where m.property_id=p.id
        and m.media_type='Image' and m.visibility='Public' and m.visible
        and not m.removed order by m.sort_order,m.id limit 1)) end
  ) into result
  from public.appointments a
  join public.customers c on c.id=a.customer_id
  left join public.users u on u.id=a.sales_id
  left join public.property_products p on p.id=a.property_id
  left join public.appointment_reviews r on r.appointment_id=a.id
  where a.id=p_id and c.auth_user_id=uid;
  if result is null then
    raise exception 'NOT_FOUND' using errcode='P0002';
  end if;
  return result;
end $$;

-- Closing a visit invites the customer to rate it.
create or replace function pose_private.appointment_review_invite() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  begin
    perform pose_private.create_notification(
      (select c.auth_user_id from public.customers c where c.id=new.customer_id),
      'appointment','Bạn thấy buổi xem nhà thế nào?',
      pose_private.notification_property_name(new.property_id)||' · Chạm để đánh giá buổi xem.',
      jsonb_build_object('screen','appointment','id',new.id),'appointment-user-review:'||new.id);
  exception when others then
    raise warning 'review invite skipped: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists appointment_review_invite on public.appointments;
create trigger appointment_review_invite after update of status on public.appointments
  for each row when (new.status='COMPLETED' and old.status is distinct from new.status)
  execute function pose_private.appointment_review_invite();

create or replace function public.pose_admin_feedback(p_kind text,p_page integer,p_open boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare items jsonb; n integer; v_open integer; v_average numeric;
begin
  perform pose_private.require_account();
  if not pose_private.catalog_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode='42501';
  end if;
  if p_kind is null or p_kind not in ('reports','reviews') or p_open is null
    or p_page is null or p_page not between 1 and 10000 then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  select count(*) into v_open from public.property_reports where resolved_at is null;
  select round(avg(rating),1) into v_average from public.appointment_reviews;
  if p_kind='reports' then
    select count(*) into n from public.property_reports r where not p_open or r.resolved_at is null;
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into items from (
      select r.id,r.reason,r.note,r.created_at,r.resolved_at,r.property_id,
        p.code as property_code,p.name as property_name,
        (select c.full_name from public.customers c where c.auth_user_id=r.user_id limit 1) as customer_name
      from public.property_reports r join public.property_products p on p.id=r.property_id
      where not p_open or r.resolved_at is null
      order by r.created_at desc,r.id limit 12 offset (p_page-1)*12) x;
  else
    select count(*) into n from public.appointment_reviews;
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into items from (
      select r.appointment_id as id,r.rating,r.comment,r.created_at,a.property_id,
        p.code as property_code,p.name as property_name,u.full_name as sales_name,
        c.full_name as customer_name
      from public.appointment_reviews r
      join public.appointments a on a.id=r.appointment_id
      left join public.property_products p on p.id=a.property_id
      left join public.users u on u.id=a.sales_id
      left join public.customers c on c.id=a.customer_id
      order by r.created_at desc,r.appointment_id limit 12 offset (p_page-1)*12) x;
  end if;
  return jsonb_build_object('items',items,'total',n,'open',v_open,'average',v_average,'page',p_page,'pageSize',12);
end $$;

create or replace function public.pose_resolve_property_report(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=pose_private.require_account();
begin
  if not pose_private.catalog_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode='42501';
  end if;
  update public.property_reports set resolved_at=coalesce(resolved_at,now()),
    resolved_by=case when resolved_at is null then actor else resolved_by end where id=p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode='P0002';
  end if;
  return jsonb_build_object('id',p_id,'resolved',true);
end $$;

-- Deleting an account keeps the sign-in row, so nothing cascades: reports go,
-- and a rating stays for the statistics without its author or words.
create or replace function pose_private.erase_customer_feedback(p_user uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  delete from public.property_reports where user_id=p_user;
  update public.appointment_reviews set user_id=null,comment='' where user_id=p_user;
end $$;
create or replace function public.pose_system_erase_customer_account(p_user uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SYSTEM_REQUIRED' using errcode='42501';
  end if;
  result:=pose_private.erase_customer_account(p_user);
  perform pose_private.erase_customer_feedback(p_user);
  return result;
end $$;

revoke all on function pose_private.erase_customer_feedback(uuid),
  pose_private.appointment_review_invite(),
  public.pose_system_erase_customer_account(uuid) from public,anon,authenticated;
grant execute on function public.pose_system_erase_customer_account(uuid) to service_role;
revoke all on function public.pose_report_property(uuid,text,text),
  public.pose_review_appointment(uuid,integer,text),
  public.pose_customer_appointment_detail(uuid),
  public.pose_admin_feedback(text,integer,boolean),
  public.pose_resolve_property_report(uuid) from public,anon;
grant execute on function public.pose_report_property(uuid,text,text),
  public.pose_review_appointment(uuid,integer,text),
  public.pose_customer_appointment_detail(uuid),
  public.pose_admin_feedback(text,integer,boolean),
  public.pose_resolve_property_report(uuid) to authenticated;
notify pgrst,'reload schema';

commit;
