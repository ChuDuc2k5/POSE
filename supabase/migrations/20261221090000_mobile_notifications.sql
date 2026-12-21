begin;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('appointment','lead','inquiry','property','system')),
  title text not null check (char_length(title) between 1 and 200),
  body text not null check (char_length(body) between 1 and 2000),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  dedupe_key text not null unique check (char_length(dedupe_key) between 1 and 300),
  read_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  push_status text not null default 'Pending' check (push_status in ('Pending','Sending','Sent','Failed','Skipped')),
  push_attempts integer not null default 0 check (push_attempts >= 0),
  push_error text,
  claimed_at timestamptz
);
create index if not exists notifications_user_created_idx on public.notifications(user_id, created_at desc, id desc) where deleted_at is null;
create index if not exists notifications_pending_idx on public.notifications(push_status, created_at) where deleted_at is null;

create table if not exists public.notification_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique check (char_length(token) between 20 and 4096),
  platform text not null check (platform in ('android','ios')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists notification_devices_user_idx on public.notification_devices(user_id);

do $$ begin
  if to_regclass('public.appointment_events') is not null then
    alter table public.appointment_events drop constraint if exists appointment_events_actor_role_check;
    alter table public.appointment_events add constraint appointment_events_actor_role_check check (actor_role in ('Admin','Sales','User'));
  end if;
end $$;

alter table public.notifications enable row level security;
alter table public.notification_devices enable row level security;
revoke all on public.notifications, public.notification_devices from public, anon, authenticated;
grant select on public.notifications, public.notification_devices to authenticated;
create policy notifications_owner on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notification_devices_owner on public.notification_devices for select to authenticated using (user_id = auth.uid());

create or replace function pose_private.create_notification(
  p_user uuid, p_kind text, p_title text, p_body text, p_data jsonb, p_key text
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
  if p_user is null or p_kind not in ('appointment','lead','inquiry','property','system') or p_key is null then return null; end if;
  insert into public.notifications(user_id,kind,title,body,data,dedupe_key)
  values(p_user,p_kind,left(p_title,200),left(p_body,2000),coalesce(p_data,'{}'::jsonb),p_key)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  return v_id;
end $$;
revoke all on function pose_private.create_notification(uuid,text,text,text,jsonb,text) from public,anon,authenticated;

create or replace function pose_private.notification_property_name(p_property uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce((select name from public.property_products where id=p_property),'bất động sản đã chọn');
$$;
revoke all on function pose_private.notification_property_name(uuid) from public,anon,authenticated;

create or replace function pose_private.notification_lead_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient uuid; lead_name text; property_name text;
begin
  begin
  if new.is_active and (tg_op='INSERT' or old.is_active is distinct from true or old.sales_id is distinct from new.sales_id) then
    select auth_user_id into recipient from public.users where id=new.sales_id;
    select c.full_name, pose_private.notification_property_name(l.property_id) into lead_name, property_name
      from public.leads l join public.customers c on c.id=l.customer_id where l.id=new.lead_id;
    perform pose_private.create_notification(recipient,'lead','Lead mới được giao',
      coalesce(lead_name,'Khách hàng')||' được giao cho bạn'||case when property_name is not null then ' · '||property_name else '' end,
      jsonb_build_object('screen','lead','id',new.lead_id),'lead-assigned:'||new.id);
  end if;
  exception when others then
    raise warning 'notification skipped: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists mobile_notification_lead_assignment on public.lead_assignments;
create trigger mobile_notification_lead_assignment after insert or update of sales_id,is_active on public.lead_assignments
for each row execute function pose_private.notification_lead_assignment();

create or replace function pose_private.notification_hot_lead() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient uuid; lead_name text;
begin
  begin
  if new.temperature::text = 'HOT' and (old.temperature is distinct from new.temperature) then
    select u.auth_user_id,c.full_name into recipient,lead_name
      from public.lead_assignments a join public.users u on u.id=a.sales_id join public.leads l on l.id=a.lead_id
      join public.customers c on c.id=l.customer_id where a.lead_id=new.id and a.is_active limit 1;
    perform pose_private.create_notification(recipient,'lead','Lead nóng',coalesce(lead_name,'Lead của bạn')||' vừa đạt mức nóng.',
      jsonb_build_object('screen','lead','id',new.id),'lead-hot:'||new.id||':'||new.version);
  end if;
  exception when others then
    raise warning 'notification skipped: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists mobile_notification_hot_lead on public.leads;
create trigger mobile_notification_hot_lead after update of temperature on public.leads
for each row execute function pose_private.notification_hot_lead();

create or replace function pose_private.notification_appointment() returns trigger
language plpgsql security definer set search_path='' as $$
declare sales_user uuid; customer_user uuid; property_name text; local_time text; customer_name text; actor text;
begin
  begin
    actor:=current_setting('pose.notification_actor',true);
  select u.auth_user_id into sales_user from public.users u where u.id=new.sales_id;
  select c.auth_user_id,c.full_name into customer_user,customer_name from public.customers c where c.id=new.customer_id;
  property_name:=pose_private.notification_property_name(new.property_id);
  local_time:=to_char(new.appointment_time at time zone 'Asia/Ho_Chi_Minh','HH24:MI DD/MM/YYYY');
  if tg_op='INSERT' and new.sales_id is not null then
    perform pose_private.create_notification(sales_user,'appointment','Lịch hẹn mới',property_name||' lúc '||local_time,
      jsonb_build_object('screen','appointment','id',new.id),'appointment-sales-created:'||new.id);
  end if;
  if new.status='CONFIRMED' and (tg_op='INSERT' or old.status is distinct from new.status) then
    perform pose_private.create_notification(customer_user,'appointment','Lịch hẹn đã được xác nhận',property_name||' lúc '||local_time,
      jsonb_build_object('screen','appointment','id',new.id),'appointment-user-confirmed:'||new.id||':'||new.version);
  end if;
  if tg_op='UPDATE' and new.status='CANCELLED' and old.status is distinct from new.status then
    if actor='User' then
      perform pose_private.create_notification(sales_user,'appointment','Khách hàng đã huỷ lịch hẹn',property_name||' · '||local_time,
        jsonb_build_object('screen','appointment','id',new.id),'appointment-sales-cancelled:'||new.id||':'||new.version);
    else
      perform pose_private.create_notification(customer_user,'appointment','Lịch hẹn đã được huỷ',property_name||' · '||local_time,
        jsonb_build_object('screen','appointment','id',new.id),'appointment-user-cancelled:'||new.id||':'||new.version);
    end if;
  elsif tg_op='UPDATE' and new.appointment_time is distinct from old.appointment_time then
     perform pose_private.create_notification(
       customer_user,'appointment','Lịch hẹn đã được dời',
       property_name||' · '||to_char(new.appointment_time at time zone 'Asia/Ho_Chi_Minh','HH24:MI DD/MM/YYYY'),
      jsonb_build_object('screen','appointment','id',new.id),'appointment-user-rescheduled:'||new.id||':'||new.version);
  end if;
  exception when others then
    raise warning 'notification skipped: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists mobile_notification_appointment on public.appointments;
create trigger mobile_notification_appointment after insert or update of status,appointment_time,version on public.appointments
for each row execute function pose_private.notification_appointment();

create or replace function pose_private.notification_inquiry() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient uuid;
begin
  begin
  if new.source='AIBooking' then
    return new;
  end if;
  select auth_user_id into recipient from public.customers where id=new.customer_id;
  if new.user_id is not null then recipient:=new.user_id; end if;
   perform pose_private.create_notification(
     recipient,'inquiry','Đã nhận yêu cầu tư vấn',
     coalesce(new.property_name,'Yêu cầu tư vấn của bạn')||' đã được ghi nhận.',
    jsonb_build_object('screen','inquiry','id',new.id),'inquiry-received:'||new.id);
  exception when others then
    raise warning 'notification skipped: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists mobile_notification_inquiry on public.property_inquiries;
create trigger mobile_notification_inquiry after insert on public.property_inquiries
for each row execute function pose_private.notification_inquiry();

create or replace function pose_private.notification_handoff() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient uuid; lead_name text;
begin
  begin
  if new.kind='Handoff' then
    select c.auth_user_id,c.full_name into recipient,lead_name from public.leads l join public.customers c on c.id=l.customer_id where l.id=new.lead_id;
     perform pose_private.create_notification(
       recipient,'inquiry','Đã nhận yêu cầu tư vấn',
       coalesce(lead_name,'Yêu cầu của bạn')||' đã được chuyển tới chuyên viên.',
      jsonb_build_object('screen','inquiry','id',new.id),'handoff-received:'||new.id);
  end if;
  exception when others then
    raise warning 'notification skipped: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists mobile_notification_handoff on public.lead_tasks;
create trigger mobile_notification_handoff after insert on public.lead_tasks
for each row execute function pose_private.notification_handoff();

create or replace function pose_private.notification_reminders(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  insert into public.notifications(user_id,kind,title,body,data,dedupe_key)
   select recipient.user_id,'appointment','Nhắc lịch hẹn',
     pose_private.notification_property_name(a.property_id)||' lúc '||
     to_char(a.appointment_time at time zone 'Asia/Ho_Chi_Minh','HH24:MI DD/MM/YYYY'),
    jsonb_build_object('screen','appointment','id',a.id),'appointment-reminder:'||a.id||':'||recipient.user_id
  from public.appointments a
  cross join lateral (select u.auth_user_id as user_id from public.users u where u.id=a.sales_id
    union all select c.auth_user_id from public.customers c where c.id=a.customer_id) recipient
  where recipient.user_id is not null
    and a.status in ('SCHEDULED','CONFIRMED')
    and a.appointment_time between p_now+interval '115 minutes' and p_now+interval '125 minutes'
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.pose_system_notification_tick(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  return jsonb_build_object('reminders',pose_private.notification_reminders(p_now));
end $$;

create or replace function public.pose_system_notification_claim(p_limit integer default 50) returns jsonb
language plpgsql security definer set search_path='' as $$
declare n record; items jsonb:='[]'::jsonb; stamp timestamptz:=clock_timestamp();
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  update public.notifications set push_status='Failed',push_error='DELIVERY_UNKNOWN'
    where push_status='Sending' and claimed_at<stamp-interval '10 minutes';
  for n in select x.* from public.notifications x where x.push_status='Pending' order by x.created_at,x.id
    limit least(100,greatest(1,coalesce(p_limit,50))) for update skip locked loop
    update public.notifications set push_status='Sending',push_attempts=push_attempts+1,claimed_at=stamp where id=n.id;
    items:=items||jsonb_build_array(jsonb_build_object('id',n.id,'user_id',n.user_id,'title',n.title,'body',n.body,'data',n.data,
       'devices',coalesce((select jsonb_agg(jsonb_build_object(
         'id',d.id,'token',d.token,'platform',d.platform
       )) from public.notification_devices d where d.user_id=n.user_id),'[]'::jsonb)));
  end loop;
  return jsonb_build_object('items',items);
end $$;

create or replace function public.pose_system_notification_finish(p_id uuid,p_status text,p_error text default null) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  if p_status not in ('Sent','Failed','Skipped') then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  update public.notifications set push_status=p_status,push_error=left(p_error,1000) where id=p_id and push_status='Sending';
end $$;
 revoke all on function public.pose_system_notification_tick(timestamptz),
   public.pose_system_notification_claim(integer),
   public.pose_system_notification_finish(uuid,text,text)
   from public,anon,authenticated;
 grant execute on function public.pose_system_notification_tick(timestamptz),
   public.pose_system_notification_claim(integer),
   public.pose_system_notification_finish(uuid,text,text)
   to service_role;

create or replace function pose_private.mobile_notifications(p_kind text,p_cursor text,p_limit integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid();
  result jsonb;
  next_cursor text;
  unread integer;
  cursor_created timestamptz;
  cursor_id uuid;
  page_last record;
begin
  if uid is null or (select pose_private.pose_access_context()->>'role') not in ('User','Sales') then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
  if p_kind is not null and p_kind not in ('appointment','lead','inquiry','property','system') then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  if p_cursor is not null then
    if p_cursor !~ '^[^|]+\|[0-9a-fA-F-]{36}$' then
      raise exception 'INVALID_INPUT' using errcode='22023';
    end if;
    begin
      cursor_created:=split_part(p_cursor,'|',1)::timestamptz;
      cursor_id:=split_part(p_cursor,'|',2)::uuid;
    exception when others then
      raise exception 'INVALID_INPUT' using errcode='22023';
    end;
  end if;
  select count(*) into unread
    from public.notifications
    where user_id=uid and deleted_at is null and read_at is null;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]'::jsonb)
    into result
    from (
      select * from public.notifications n
      where n.user_id=uid and n.deleted_at is null
        and (p_kind is null or n.kind=p_kind)
        and (p_cursor is null or (n.created_at,n.id)<(cursor_created,cursor_id))
      order by n.created_at desc,n.id desc
      limit p_limit
    ) x;
  select x.created_at,x.id into page_last
    from (
      select n.created_at,n.id
      from public.notifications n
      where n.user_id=uid and n.deleted_at is null
        and (p_kind is null or n.kind=p_kind)
        and (p_cursor is null or (n.created_at,n.id)<(cursor_created,cursor_id))
      order by n.created_at desc,n.id desc
      limit p_limit
    ) x
    order by x.created_at asc,x.id asc
    limit 1;
  if page_last.id is not null and (select count(*) from (
    select 1 from public.notifications n
    where n.user_id=uid and n.deleted_at is null
      and (p_kind is null or n.kind=p_kind)
      and (p_cursor is null or (n.created_at,n.id)<(cursor_created,cursor_id))
    limit p_limit
  ) page)=p_limit then
    next_cursor:=page_last.created_at::text||'|'||page_last.id::text;
  end if;
  return jsonb_build_object('items',result,'nextCursor',next_cursor,'unreadCount',unread);
end $$;

create or replace function pose_private.mobile_notification_read(p_id uuid,p_all boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); n integer;
begin
  if (select pose_private.pose_access_context()->>'role') not in ('User','Sales') then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
  if p_all then update public.notifications set read_at=coalesce(read_at,now()) where user_id=uid and deleted_at is null;
  else update public.notifications set read_at=coalesce(read_at,now()) where id=p_id and user_id=uid and deleted_at is null; end if;
  get diagnostics n=row_count; return jsonb_build_object('updated',n);
end $$;
create or replace function pose_private.mobile_notification_delete(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if (select pose_private.pose_access_context()->>'role') not in ('User','Sales') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  update public.notifications set deleted_at=now() where id=p_id and user_id=auth.uid() and deleted_at is null;
  return jsonb_build_object('deleted',true);
end $$;
create or replace function pose_private.mobile_notification_device(p_token text,p_platform text,p_remove boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if (select pose_private.pose_access_context()->>'role') not in ('User','Sales') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if p_token is null or char_length(p_token) not between 20 and 4096
    or (not p_remove and p_platform not in ('android','ios')) then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  if p_remove then
    delete from public.notification_devices
    where token=p_token and user_id=auth.uid();
  else
    insert into public.notification_devices(user_id,token,platform,last_seen_at)
    values(auth.uid(),p_token,p_platform,now())
    on conflict(token) do update set user_id=excluded.user_id,
      platform=excluded.platform,last_seen_at=now();
  end if;
  return jsonb_build_object('ok',true);
end $$;
create or replace function public.pose_mobile_notifications(
  p_kind text default null, p_cursor text default null, p_limit integer default 20
) returns jsonb language sql security invoker set search_path='' as $$
  select pose_private.mobile_notifications(p_kind,p_cursor,p_limit);
$$;
create or replace function public.pose_mobile_notification_read(p_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select pose_private.mobile_notification_read(p_id,false);
$$;
create or replace function public.pose_mobile_notification_read_all()
returns jsonb language sql security invoker set search_path='' as $$
  select pose_private.mobile_notification_read(null,true);
$$;
create or replace function public.pose_mobile_notification_delete(p_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select pose_private.mobile_notification_delete(p_id);
$$;
create or replace function public.pose_mobile_notification_device(p_token text,p_platform text)
returns jsonb language sql security invoker set search_path='' as $$
  select pose_private.mobile_notification_device(p_token,p_platform,false);
$$;
create or replace function public.pose_mobile_notification_device_delete(p_token text)
returns jsonb language sql security invoker set search_path='' as $$
  select pose_private.mobile_notification_device(p_token,null,true);
$$;
revoke all on function public.pose_mobile_notifications(text,text,integer),
  public.pose_mobile_notification_read(uuid),public.pose_mobile_notification_read_all(),
  public.pose_mobile_notification_delete(uuid),public.pose_mobile_notification_device(text,text),
  public.pose_mobile_notification_device_delete(text) from public,anon;
grant execute on function public.pose_mobile_notifications(text,text,integer),
  public.pose_mobile_notification_read(uuid),public.pose_mobile_notification_read_all(),
  public.pose_mobile_notification_delete(uuid),public.pose_mobile_notification_device(text,text),
  public.pose_mobile_notification_device_delete(text) to authenticated;

create or replace function public.pose_customer_appointments(p_scope text default 'upcoming',p_page integer default 1) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=pose_private.require_customer(); items jsonb;
begin
  if p_scope not in ('upcoming','past') or p_page not between 1 and 10000 then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.starts_at desc),'[]'::jsonb) into items from (
    select a.id,a.appointment_time as starts_at,a.ends_at,a.status,u.full_name as sales_name,
       case when p.id is null then null else jsonb_build_object(
         'id',p.id,'name',p.name,'thumbnail_id',(select m.id
           from public.property_media m where m.property_id=p.id
             and m.media_type='Image' and m.visibility='Public'
             and m.visible and not m.removed
           order by m.sort_order,m.id limit 1)) end as property
     from public.appointments a
     join public.customers c on c.id=a.customer_id
     left join public.users u on u.id=a.sales_id
     left join public.property_products p on p.id=a.property_id
    where c.auth_user_id=uid and (p_scope='upcoming' and a.appointment_time>=now() or p_scope='past' and a.appointment_time<now())
    order by case when p_scope='upcoming' then a.appointment_time end asc nulls last,
      case when p_scope='past' then a.appointment_time end desc nulls last
    limit 50 offset (p_page-1)*50) x;
  return jsonb_build_object('items',items,'page',p_page,'pageSize',50);
end $$;
create or replace function public.pose_customer_appointment_detail(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=pose_private.require_customer(); result jsonb;
begin
  select jsonb_build_object(
    'id',a.id,'starts_at',a.appointment_time,'ends_at',a.ends_at,
    'status',a.status,'notes',a.notes,'cancel_reason',a.cancel_reason,
    'sales_name',u.full_name,'property',case when p.id is null then null
    else jsonb_build_object('id',p.id,'name',p.name,'thumbnail_id',(
      select m.id from public.property_media m where m.property_id=p.id
        and m.media_type='Image' and m.visibility='Public' and m.visible
        and not m.removed order by m.sort_order,m.id limit 1)) end
  ) into result
  from public.appointments a
  join public.customers c on c.id=a.customer_id
  left join public.users u on u.id=a.sales_id
  left join public.property_products p on p.id=a.property_id
  where a.id=p_id and c.auth_user_id=uid;
  if result is null then
    raise exception 'NOT_FOUND' using errcode='P0002';
  end if;
  return result;
end $$;
create or replace function public.pose_customer_appointment_cancel(p_id uuid,p_reason text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=pose_private.require_customer(); a public.appointments; actor uuid:=auth.uid();
begin
  select ap.* into a from public.appointments ap
  join public.customers c on c.id=ap.customer_id
  where ap.id=p_id and c.auth_user_id=uid for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode='P0002';
  end if;
  if a.appointment_time<=now() or a.status not in ('SCHEDULED','CONFIRMED') then
    raise exception 'NOT_CANCELLABLE' using errcode='P0003';
  end if;
  perform set_config('pose.notification_actor','User',true);
  update public.appointments set status='CANCELLED',
    cancel_reason=left(btrim(coalesce(p_reason,'')),1000),version=version+1,
    updated_at=now() where id=p_id;
  insert into public.appointment_events(
    appointment_id,actor_id,actor_role,action,reason,before_data,after_data
  ) values(
    p_id,actor,'User','cancel',left(btrim(coalesce(p_reason,'')),1000),
    to_jsonb(a),to_jsonb((select ap from public.appointments ap where ap.id=p_id))
  );
  return jsonb_build_object('cancelled',true,'id',p_id);
end $$;
revoke all on function public.pose_customer_appointments(text,integer),
  public.pose_customer_appointment_detail(uuid),public.pose_customer_appointment_cancel(uuid,text)
  from public,anon;
grant execute on function public.pose_customer_appointments(text,integer),
  public.pose_customer_appointment_detail(uuid),public.pose_customer_appointment_cancel(uuid,text)
  to authenticated;

create or replace function public.pose_sales_summary()
returns jsonb language plpgsql security definer set search_path='' as $$
declare role text:=pose_private.lead_staff(); sales uuid:=pose_private.lead_directory(); upcoming jsonb; activities jsonb; today date;
begin
  if role<>'Sales' then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
  today:=(now() at time zone 'Asia/Ho_Chi_Minh')::date;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.starts_at),'[]'::jsonb) into upcoming from (
    select a.id,a.appointment_time as starts_at,a.status,p.name as property_name,c.full_name as customer_name
    from public.appointments a
    join public.customers c on c.id=a.customer_id
    left join public.property_products p on p.id=a.property_id
    where a.sales_id=sales and a.status in ('SCHEDULED','CONFIRMED')
      and a.appointment_time>=now()
    order by a.appointment_time limit 5
  ) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.occurred_at desc),'[]'::jsonb)
  into activities from (
    select a.id,a.lead_id,a.channel,a.content,a.occurred_at
    from public.consultation_activities a where a.sales_id=sales
    order by a.occurred_at desc limit 10
  ) x;
  return jsonb_build_object(
    'newLeads',(select count(*) from public.lead_assignments a
      join public.leads l on l.id=a.lead_id where a.sales_id=sales and a.is_active
      and l.created_at>=today::timestamp at time zone 'Asia/Ho_Chi_Minh'
      and l.created_at<(today+1)::timestamp at time zone 'Asia/Ho_Chi_Minh'),
    'hotLeads',(select count(*) from public.lead_assignments a
      join public.leads l on l.id=a.lead_id where a.sales_id=sales and a.is_active
      and l.temperature::text='HOT'),
    'appointmentsToday',(select count(*) from public.appointments a
      where a.sales_id=sales
      and a.appointment_time>=today::timestamp at time zone 'Asia/Ho_Chi_Minh'
      and a.appointment_time<(today+1)::timestamp at time zone 'Asia/Ho_Chi_Minh'
      and a.status in ('SCHEDULED','CONFIRMED')),
    'upcomingAppointments',upcoming,'recentActivities',activities
  );
end $$;
revoke all on function public.pose_sales_summary() from public,anon;
grant execute on function public.pose_sales_summary() to authenticated;

commit;
