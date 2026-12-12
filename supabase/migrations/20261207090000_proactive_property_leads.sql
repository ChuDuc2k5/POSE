begin;

-- Apply after the existing AI booking, campaign audience and M04/M09 scripts.
alter table public.leads
  add column property_id uuid references public.property_products(id) on delete restrict,
  add column behavior_score integer check (behavior_score between 0 and 100),
  add column behavior_signals jsonb,
  add column behavior_qualification jsonb,
  add column behavior_evaluated_at timestamptz;
alter table public.leads drop constraint leads_source_check;
alter table public.leads add constraint leads_source_check
  check (source in ('Inquiry','WebChat','Call','Manual','Import','AIBehavior'));
alter table public.leads add constraint leads_behavior_property_check check (source<>'AIBehavior' or property_id is not null);
create unique index leads_customer_property_idx on public.leads(customer_id,property_id) where property_id is not null;
drop index if exists public.leads_one_open_customer_idx;
create unique index leads_one_open_unspecified_customer_idx on public.leads(customer_id)
  where property_id is null and status not in ('CONVERTED','LOST');

alter table public.appointments alter column lead_id drop not null;
alter table public.lead_tasks alter column lead_id drop not null;
alter table public.lead_tasks
  add column customer_id uuid references public.customers(id) on delete restrict,
  add column property_id uuid references public.property_products(id) on delete restrict;
alter table public.lead_tasks add constraint lead_tasks_subject_check
  check (lead_id is not null or (kind='Handoff' and customer_id is not null));

create table pose_private.lead_behavior_permissions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled_at timestamptz not null
);
create table pose_private.lead_behavior_signals (
  user_id uuid not null references auth.users(id) on delete cascade,
  property_id uuid not null references public.property_products(id) on delete cascade,
  kind text not null check (kind in ('view','favorite','chat_price','chat_detail','booking')),
  local_day date not null,
  occurred_at timestamptz not null,
  session_id uuid,
  primary key (user_id,property_id,kind,local_day)
);
create index lead_behavior_signals_retention_idx on pose_private.lead_behavior_signals(occurred_at);
create table pose_private.lead_behavior_queue (
  user_id uuid not null references auth.users(id) on delete cascade,
  property_id uuid not null references public.property_products(id) on delete cascade,
  run_after timestamptz not null,
  primary key (user_id,property_id)
);
create index lead_behavior_queue_due_idx on pose_private.lead_behavior_queue(run_after);
alter table pose_private.lead_behavior_permissions enable row level security;
alter table pose_private.lead_behavior_signals enable row level security;
alter table pose_private.lead_behavior_queue enable row level security;
revoke all on pose_private.lead_behavior_permissions,pose_private.lead_behavior_signals,pose_private.lead_behavior_queue
  from public,anon,authenticated;

create function pose_private.lead_behavior_wake(p_user uuid,p_property uuid) returns void
language sql set search_path='' as $$
  insert into pose_private.lead_behavior_queue(user_id,property_id,run_after)
  values(p_user,p_property,clock_timestamp())
  on conflict(user_id,property_id) do update
    set run_after=least(excluded.run_after,lead_behavior_queue.run_after);
$$;

create function pose_private.lead_behavior_record(p_user uuid,p_property uuid,p_kind text,p_session uuid default null)
returns boolean language plpgsql set search_path='' as $$
declare stamp timestamptz:=clock_timestamp(); recorded integer;
begin
  -- Serialize with consent changes, identity upserts and chatbot booking.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,3));
  if not exists(select 1 from pose_private.lead_behavior_permissions where user_id=p_user) then return false; end if;
  if not exists(select 1 from public.property_public_catalog where id=p_property) then return false; end if;
  if p_kind<>'booking' and (select count(*) from pose_private.lead_behavior_signals s where s.user_id=p_user
    and s.local_day=(stamp at time zone 'Asia/Ho_Chi_Minh')::date and s.kind<>'booking')>=150 then return false; end if;
  insert into pose_private.lead_behavior_signals(user_id,property_id,kind,local_day,occurred_at,session_id)
  values(p_user,p_property,p_kind,(stamp at time zone 'Asia/Ho_Chi_Minh')::date,stamp,p_session)
  on conflict do nothing;
  get diagnostics recorded=row_count;
  if recorded>0 then perform pose_private.lead_behavior_wake(p_user,p_property); end if;
  return recorded>0;
end $$;

create function public.pose_lead_behavior_preference(p_enabled boolean default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=pose_private.require_customer(); enabled boolean;
begin
  if p_enabled is not null then
    perform pg_advisory_xact_lock(hashtextextended(actor::text,3));
    if p_enabled then
      insert into pose_private.lead_behavior_permissions values(actor,clock_timestamp()) on conflict do nothing;
    else
      delete from pose_private.lead_behavior_permissions where user_id=actor;
      delete from pose_private.lead_behavior_signals where user_id=actor;
      delete from pose_private.lead_behavior_queue where user_id=actor;
    end if;
  end if;
  select exists(select 1 from pose_private.lead_behavior_permissions where user_id=actor) into enabled;
  return jsonb_build_object('enabled',enabled);
end $$;

create function public.pose_system_record_lead_chat(p_session uuid,p_user uuid,p_property uuid,p_kind text) returns boolean
language plpgsql security definer set search_path='' as $$
declare recorded boolean;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  if p_kind not in ('chat_price','chat_detail') or not exists (
    select 1 from public.ai_chat_sessions where id=p_session and user_id=p_user
  ) then return false; end if;
  recorded:=pose_private.lead_behavior_record(p_user,p_property,p_kind,p_session);
  if recorded then
    update public.ai_chat_sessions s set lead_id=l.id
    from public.leads l join public.customers c on c.id=l.customer_id
    where s.id=p_session and s.lead_id is null and c.auth_user_id=p_user and l.property_id=p_property
      and not l.archived and l.status not in ('CONVERTED','LOST')
      and not exists(select 1 from pose_private.lead_behavior_signals x where x.session_id=p_session
        and x.user_id=p_user and x.property_id<>p_property);
  end if;
  return recorded;
end $$;

-- Keep existing M07 view data for customers with an established profile. The Agent's
-- separate opt-in store accepts views from an authenticated account before that profile exists.
create or replace function pose_private.record_property_view(p_property uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=pose_private.require_customer(); customer uuid; recorded boolean; old_recorded boolean:=false;
  today date:=(now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if p_property is null or not exists(select 1 from public.property_public_catalog where id=p_property) then
    raise exception 'NOT_FOUND' using errcode='P0002';
  end if;
  recorded:=pose_private.lead_behavior_record(actor,p_property,'view');
  select id into customer from public.customers where auth_user_id=actor;
  if customer is not null then
    if (select count(*) from public.property_views where user_id=actor and created_at>=now()-interval '1 day')>=100 then
      raise exception 'VIEW_RATE_LIMIT' using errcode='22023';
    end if;
    insert into public.property_views(customer_id,user_id,property_id,viewed_on)
    values(customer,actor,p_property,today) on conflict do nothing returning true into old_recorded;
  end if;
  return jsonb_build_object('property_id',p_property,'recorded',recorded or coalesce(old_recorded,false),'viewed_on',today);
end $$;

create function pose_private.lead_behavior_favorite() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    perform pose_private.lead_behavior_record(new.user_id,new.property_id,'favorite');
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(old.user_id::text,3));
  if exists(select 1 from pose_private.lead_behavior_permissions where user_id=old.user_id) then
    perform pose_private.lead_behavior_wake(old.user_id,old.property_id);
  end if;
  return old;
end $$;
create trigger lead_behavior_favorite after insert or delete on public.customer_property_favorites
for each row execute function pose_private.lead_behavior_favorite();

create function pose_private.lead_behavior_booking() returns trigger
language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  if new.source in ('AI','User') and new.property_id is not null then
    select auth_user_id into actor from public.customers where id=new.customer_id;
    if actor is not null then perform pose_private.lead_behavior_record(actor,new.property_id,'booking'); end if;
  end if;
  return new;
end $$;
create trigger lead_behavior_booking after insert on public.appointments
for each row execute function pose_private.lead_behavior_booking();

-- An explicit property on an old lead is reusable. Leave ambiguous histories untouched.
create function pose_private.lead_for_property(p_customer uuid,p_property uuid) returns uuid
language sql stable set search_path='' as $$
  select coalesce(
    (select id from public.leads where customer_id=p_customer and property_id=p_property),
    (select case when count(*)=1 then min(l.id::text)::uuid end
      from public.leads l
      cross join lateral (
        select min(candidate) as exact_property from (
          select nullif(l.needs#>>'{management,selected_property_id}','') as candidate
          union
          select a.property_id::text from public.appointments a where a.lead_id=l.id and a.customer_id=p_customer
          union
          select i.property_id::text from public.property_inquiries i where i.lead_id=l.id and i.customer_id=p_customer
        ) observed having count(candidate)=1
      ) matching
      where l.customer_id=p_customer and l.property_id is null and matching.exact_property=p_property::text)
  );
$$;

create function pose_private.lead_behavior_score(p_user uuid,p_property uuid,p_now timestamptz)
returns jsonb language sql stable set search_path='' as $$
  with recent as (
    select s.* from pose_private.lead_behavior_signals s
    join pose_private.lead_behavior_permissions p using(user_id)
    where s.user_id=p_user and s.property_id=p_property and s.occurred_at>=p_now-interval '14 days'
      and s.occurred_at>=p.enabled_at
      and (s.kind<>'favorite' or exists(select 1 from public.customer_property_favorites f
        where f.user_id=s.user_id and f.property_id=s.property_id))
      and (s.kind<>'booking' or exists(select 1 from public.appointments a join public.customers c on c.id=a.customer_id
        where c.auth_user_id=s.user_id and a.property_id=s.property_id and a.source in ('AI','User')
          and a.status in ('SCHEDULED','CONFIRMED','COMPLETED') and a.created_at>=p_now-interval '14 days'
          and a.created_at>=p.enabled_at))
  ), signals as (
    select * from (values
      ('view',10,(select count(*)>0 from recent where kind='view')),
      ('return',10,(select count(distinct local_day)>=2 from recent where kind<>'booking')),
      ('repeat_view',15,(select count(distinct local_day)>=2 from recent where kind='view')),
      ('favorite',15,(select count(*)>0 from recent where kind='favorite')),
      ('chat_price',20,(select count(*)>0 from recent where kind='chat_price')),
      ('chat_detail',15,(select count(*)>0 from recent where kind='chat_detail')),
      ('booking',60,(select count(*)>0 from recent where kind='booking'))
    ) v(kind,points,matched) where matched
  )
  select jsonb_build_object('score',least(100,coalesce(sum(points),0)),
    'signals',coalesce(jsonb_object_agg(kind,points),'{}'::jsonb),
    'expires', (select min(occurred_at)+interval '14 days'+interval '1 second' from recent)) from signals;
$$;

create function pose_private.lead_behavior_evaluate(p_user uuid,p_property uuid,p_now timestamptz) returns void
language plpgsql set search_path='' as $$
declare score jsonb; points integer; next_check timestamptz; identity record; customer public.customers;
  lead public.leads; v_lead_id uuid; did_create boolean:=false;
begin
  if not exists(select 1 from pose_private.lead_behavior_permissions where user_id=p_user) then
    delete from pose_private.lead_behavior_queue where user_id=p_user and property_id=p_property;
    return;
  end if;
  score:=pose_private.lead_behavior_score(p_user,p_property,p_now);
  points:=(score->>'score')::integer;
  next_check:=(score->>'expires')::timestamptz;
  select u.email, u.phone_confirmed_at, p.contact_phone,
    coalesce(nullif(trim(p.display_name),''),'Khách hàng TERAVA') full_name into identity
  from auth.users u join public.account_profiles p on p.user_id=u.id
  where u.id=p_user and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
    and coalesce(u.raw_app_meta_data->>'role','User')='User'
    and coalesce(u.raw_app_meta_data->>'account_status','active')='active'
    and (u.banned_until is null or u.banned_until<=p_now)
    and u.phone_confirmed_at is not null and p.contact_phone~'^[+][1-9][0-9]{7,14}$'
    and ltrim(u.phone,'+')=ltrim(p.contact_phone,'+');
  if found then
    select * into customer from public.customers where auth_user_id=p_user for update;
    if points>=60 and (customer.id is null or customer.phone is distinct from identity.contact_phone or customer.phone_verified_at is null) then
      perform pg_advisory_xact_lock(hashtextextended(identity.contact_phone,3));
      if exists(select 1 from public.customers c where c.id is distinct from customer.id
        and (ltrim(c.phone,'+')=ltrim(identity.contact_phone,'+')
          or (identity.contact_phone like '+84%' and c.phone='0'||substring(identity.contact_phone from 4)))) then
        next_check:=least(next_check,p_now+interval '5 minutes');
      elsif customer.id is null then
        insert into public.customers(full_name,phone,email,source,auth_user_id,phone_verified_at)
        values(identity.full_name,identity.contact_phone,identity.email,'WebChat',p_user,identity.phone_confirmed_at)
        returning * into customer;
      else
        update public.customers set phone=identity.contact_phone,phone_verified_at=identity.phone_confirmed_at
        where id=customer.id returning * into customer;
      end if;
    end if;
    if customer.id is not null and customer.phone=identity.contact_phone and customer.phone_verified_at is not null then
      v_lead_id:=pose_private.lead_for_property(customer.id,p_property);
      if v_lead_id is null and points>=60 and exists(select 1 from public.property_public_catalog where id=p_property) then
        insert into public.leads(customer_id,property_id,source) values(customer.id,p_property,'AIBehavior')
        on conflict(customer_id,property_id) where property_id is not null do nothing returning id into v_lead_id;
        did_create:=v_lead_id is not null;
        v_lead_id:=coalesce(v_lead_id,pose_private.lead_for_property(customer.id,p_property));
      end if;
      if v_lead_id is not null then
        select * into lead from public.leads where id=v_lead_id for update;
        if points>=60 and (did_create or ((lead.archived or lead.status in ('CONVERTED','LOST'))
          and (lead.behavior_score is null or lead.behavior_score<60
            or exists(select 1 from pose_private.lead_behavior_signals s where s.user_id=p_user
              and s.property_id=p_property and s.occurred_at>lead.behavior_evaluated_at)))) then
          insert into public.lead_events(lead_id,actor_kind,action,after_data)
          values(v_lead_id,'AI',case when did_create then 'lead_behavior_created' else 'lead_behavior_renewed' end,
            jsonb_build_object('property_id',p_property,'score',points,'signals',score->'signals'));
        end if;
        update public.leads set property_id=coalesce(property_id,p_property),behavior_score=points,
          behavior_signals=score->'signals',behavior_evaluated_at=p_now,
          behavior_qualification=case when did_create then score-'expires' else behavior_qualification end
          where id=v_lead_id;
        with available_bookings as (
          select id from public.appointments where lead_id is null and customer_id=customer.id
            and property_id=p_property and source in ('AI','User') for update skip locked
        )
        update public.appointments set lead_id=lead.id where id in (select id from available_bookings);
        if exists(select 1 from public.appointments where lead_id is null and customer_id=customer.id
          and property_id=p_property and source in ('AI','User')) then
          next_check:=least(next_check,p_now+interval '10 seconds');
        end if;
        if not lead.archived and lead.status not in ('CONVERTED','LOST') then
          with sessions_to_link as (
            select s.id from public.ai_chat_sessions s where s.user_id=p_user and s.lead_id is null
              and exists(select 1 from pose_private.lead_behavior_signals x where x.session_id=s.id
                and x.user_id=p_user and x.property_id=p_property)
              and not exists(select 1 from pose_private.lead_behavior_signals x where x.session_id=s.id
                and x.user_id=p_user and x.property_id<>p_property)
            for update skip locked
          )
          update public.ai_chat_sessions set lead_id=lead.id where id in (select id from sessions_to_link);
        end if;
        update public.lead_tasks set lead_id=lead.id
          where lead_id is null and customer_id=customer.id and property_id=p_property and kind='Handoff';
        update public.property_inquiries set lead_id=lead.id
          where lead_id is null and customer_id=customer.id and property_id=p_property and source='AIBooking';
      end if;
    end if;
  elsif points>=60 then
    next_check:=least(next_check,p_now+interval '5 minutes');
  end if;
  if next_check is null then
    delete from pose_private.lead_behavior_queue where user_id=p_user and property_id=p_property;
  else
    update pose_private.lead_behavior_queue set run_after=next_check where user_id=p_user and property_id=p_property;
  end if;
end $$;

create function public.pose_system_evaluate_lead_behavior(p_limit integer default 25) returns jsonb
language plpgsql security definer set search_path='' as $$
declare pair record; stamp timestamptz:=clock_timestamp(); processed integer:=0; failed integer:=0;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  for pair in select * from pose_private.lead_behavior_queue where run_after<=stamp
    order by run_after,user_id,property_id limit least(50,greatest(1,coalesce(p_limit,25))) loop
    if not pg_try_advisory_xact_lock(hashtextextended(pair.user_id::text,3)) then continue; end if;
    if not exists(select 1 from pose_private.lead_behavior_queue q where q.user_id=pair.user_id
      and q.property_id=pair.property_id and q.run_after<=stamp) then continue; end if;
    begin
      perform pose_private.lead_behavior_evaluate(pair.user_id,pair.property_id,stamp);
      processed:=processed+1;
    exception when others then
      raise warning 'Lead behavior evaluation failed (%)',sqlstate;
      update pose_private.lead_behavior_queue set run_after=stamp+interval '1 minute'
        where user_id=pair.user_id and property_id=pair.property_id;
      failed:=failed+1;
    end;
  end loop;
  delete from pose_private.lead_behavior_signals where ctid in (
    select ctid from pose_private.lead_behavior_signals where occurred_at<stamp-interval '14 days' limit 500
  );
  return jsonb_build_object('processed',processed,'failed',failed);
end $$;

revoke execute on function
  pose_private.lead_behavior_wake(uuid,uuid),pose_private.lead_behavior_record(uuid,uuid,text,uuid),
  pose_private.lead_behavior_favorite(),pose_private.lead_behavior_booking(),pose_private.lead_for_property(uuid,uuid),
  pose_private.lead_behavior_score(uuid,uuid,timestamptz),pose_private.lead_behavior_evaluate(uuid,uuid,timestamptz)
from public,anon,authenticated;
revoke all on function public.pose_lead_behavior_preference(boolean) from public,anon,authenticated;
grant execute on function public.pose_lead_behavior_preference(boolean) to authenticated;
revoke all on function public.pose_system_record_lead_chat(uuid,uuid,uuid,text),public.pose_system_evaluate_lead_behavior(integer)
  from public,anon,authenticated;
grant execute on function public.pose_system_record_lead_chat(uuid,uuid,uuid,text),public.pose_system_evaluate_lead_behavior(integer)
  to service_role;


-- Booking remains transactional and no longer creates leads.
create or replace function pose_private.ai_create_appointment(p_property uuid,p_start timestamptz,p_end timestamptz,p_sales uuid,p_note text,p_session uuid,p_request_key text,p_phone text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=pose_private.require_account(); v_customer uuid; v_lead uuid; prop record; v_sales uuid; v_sales_name text; existing record; v_id uuid; opts jsonb; profile jsonb; v_phone text; v_verified boolean:=false; v_auth auth.users; v_customer_name text; v_email text; v_inquiry_message text; v_inquiry_consent jsonb; v_customer_verified_at timestamptz;
begin
  if (select pose_private.pose_access_context()->>'role') is distinct from 'User' then raise exception 'CUSTOMER_REQUIRED' using errcode='42501'; end if;
  if p_property is null or p_start is null or p_request_key is null or char_length(btrim(p_request_key)) not between 8 and 200 or p_note is not null and char_length(p_note)>500 then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  if p_start < now()+interval '1 hour' or p_start > now()+interval '60 days' then raise exception 'TIME_WINDOW_INVALID' using errcode='22023'; end if;
  if (p_start at time zone 'Asia/Ho_Chi_Minh')::time < time '08:00' or (p_start at time zone 'Asia/Ho_Chi_Minh')::time >= time '20:00' then raise exception 'TIME_WINDOW_INVALID' using errcode='22023'; end if;
  if p_end is not null and (p_end<=p_start or p_end>p_start+interval '2 hours') then raise exception 'TIME_WINDOW_INVALID' using errcode='22023'; end if;
  p_end:=coalesce(p_end,p_start+interval '60 minutes');
  select * into prop from public.property_products where id=p_property and publication='Published' and availability='Available';
  if not found then raise exception 'PROPERTY_NOT_FOUND' using errcode='P0002'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text,3));
  select c.id,c.full_name,c.phone,c.phone_verified_at into v_customer,v_customer_name,v_phone,v_customer_verified_at from public.customers c where c.auth_user_id=actor limit 1;
  v_verified:=v_customer is not null and v_customer_verified_at is not null;
  select email into v_email from auth.users where id=actor;
  -- First booking creates the customer the same way the AI handoff does. A verified profile phone is
  -- preferred; otherwise the number entered in the booking form is kept as unverified.
  if v_customer is null then
    profile:=pose_private.read_profile(); select * into v_auth from auth.users where id=actor;
    v_verified:=coalesce((profile->>'phoneVerified')::boolean,false) and coalesce(profile->>'phone','') ~ '^[+][1-9][0-9]{7,14}$';
    v_phone:=case when v_verified then profile->>'phone' else nullif(btrim(p_phone),'') end;
    if v_phone is null or v_phone !~ '^[+][1-9][0-9]{7,14}$' then raise exception 'PHONE_VERIFICATION_REQUIRED' using errcode='22023'; end if;
    perform pg_advisory_xact_lock(hashtextextended(v_phone,3));
    if exists(select 1 from public.customers c where ltrim(c.phone,'+')=ltrim(v_phone,'+') or v_phone like '+84%' and c.phone='0'||substring(v_phone from 4)) then raise exception 'IDENTITY_REVIEW_REQUIRED' using errcode='22023'; end if;
    insert into public.customers(full_name,phone,email,source,auth_user_id,phone_verified_at) values(profile->>'name',v_phone,v_auth.email,'WebChat',actor,case when v_verified then v_auth.phone_confirmed_at end) returning id into v_customer;
    v_customer_name:=profile->>'name';
    v_email:=v_auth.email;
  end if;
  v_lead:=pose_private.lead_for_property(v_customer,p_property);
  select a.* into existing from public.appointments a where a.idempotency_key=p_request_key and a.customer_id=v_customer limit 1;
  if found then
    if existing.property_id is distinct from p_property or existing.appointment_time is distinct from p_start
      or existing.ends_at is distinct from p_end or (p_sales is not null and existing.sales_id is distinct from p_sales) then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode='40001';
    end if;
    return jsonb_build_object('appointment_id',existing.id,'start',existing.appointment_time,
      'sales_name',(select u.full_name from public.users u where u.id=existing.sales_id),'replayed',true);
  end if;
  if p_sales is null then opts:=pose_private.ai_appointment_options(p_property,p_start); v_sales:=(opts->'sales'->0->>'id')::uuid;
  else v_sales:=p_sales; end if;
  if v_sales is not null then
    select u.full_name into v_sales_name from public.users u where u.id=v_sales and u.role='Sales' and u.account_status='active';
    if v_sales_name is null then raise exception 'SALES_NOT_AVAILABLE' using errcode='22023'; end if;
    if exists(select 1 from public.appointments a where a.sales_id=v_sales and a.status in ('SCHEDULED','CONFIRMED') and a.appointment_time<p_end and coalesce(a.ends_at,a.appointment_time+interval '60 minutes')>p_start) then raise exception 'APPOINTMENT_OVERLAP' using errcode='23P01'; end if;
  end if;
  insert into public.appointments(lead_id,customer_id,sales_id,property_id,appointment_time,ends_at,location,channel,status,notes,source,idempotency_key,title)
  values(v_lead,v_customer,v_sales,p_property,p_start,p_end,prop.location,'InPerson','SCHEDULED',nullif(concat_ws(E'\n',case when not v_verified and v_phone is not null then 'SĐT chưa xác minh: '||v_phone end,nullif(btrim(p_note),'')),''),'AI',p_request_key,left('Xem nhà: '||prop.name,200))
  returning id into v_id;
  insert into public.property_history(entity_kind,entity_id,actor_id,action,reason,after_data,source)
  values('Appointment',v_id,actor,'appointment_requested','AI chat booking',jsonb_build_object('property_id',p_property,'customer_id',v_customer,'sales_id',v_sales,'appointment_time',p_start,'ends_at',p_end),'AI');
  v_inquiry_message:='Đặt lịch xem qua Trợ lý AI'||case when nullif(btrim(p_note),'') is null then '' else E'\n'||btrim(p_note) end;
  v_inquiry_consent:='{"contact":true,"call":false,"ai":false,"transcript":false,"recording":false}'::jsonb;
  if coalesce(v_customer_name,'')='' then v_customer_name:='Khách hàng TERAVA'; end if;
  v_customer_name:=left(btrim(v_customer_name),80);
  if v_phone ~ '^[+][1-9][0-9]{7,14}$' then
    begin
      insert into public.property_inquiries(user_id,source,property_id,property_name,name,phone,email,country,channel,preferred_time,message,status,phone_verified,consent,consent_evidence,request_key,payload_fingerprint,request_payload,customer_id,lead_id)
      values(actor,'AIBooking',p_property,prop.name,v_customer_name,v_phone,coalesce(v_email,''),'VN','Phone',to_char(p_start at time zone 'Asia/Ho_Chi_Minh','DD/MM/YYYY HH24:MI'),v_inquiry_message,case when v_verified then 'Received' else 'NeedsReview' end,v_verified,v_inquiry_consent,jsonb_build_array(jsonb_build_object('purpose','contact','channel','Phone','status','Granted','source','AIBooking','recorded_at',now(),'version','2026-10-26','phone_verified',v_verified)),v_id,md5((p_request_key::text||':AIBooking')::text),jsonb_build_object('property_id',p_property,'name',v_customer_name,'phone',v_phone,'channel','Phone','preferred_time',to_char(p_start at time zone 'Asia/Ho_Chi_Minh','DD/MM/YYYY HH24:MI'),'message',v_inquiry_message,'consent',v_inquiry_consent),v_customer,v_lead);
    exception when others then
      -- An inbox failure must not roll back a successfully booked appointment.
      null;
    end;
  else
    -- Existing profiles can contain a legacy phone format; omit the inquiry rather than violating phone_e164.
    null;
  end if;
  return jsonb_build_object('appointment_id',v_id,'start',p_start,'sales_name',v_sales_name,'replayed',false);
end $$;

alter table public.lead_tasks add column requested_start timestamptz, add column requested_end timestamptz;
create or replace function pose_private.ai_handoff(p_session uuid,p_summary text,p_preferred_start timestamptz,p_preferred_end timestamptz,p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid; ctx jsonb; s public.ai_chat_sessions; l public.leads; prop uuid; profile jsonb; task public.lead_tasks; key text; cust public.customers; a auth.users; v_phone text; assignee uuid;
begin
 actor:=pose_private.require_account(); ctx:=pose_private.pose_access_context();
 if ctx->>'role' is distinct from 'User' then raise exception 'CUSTOMER_REQUIRED' using errcode='42501'; end if;
 if p_summary is null or char_length(btrim(p_summary)) not between 3 and 2000 or p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 or (p_preferred_start is null)<>(p_preferred_end is null) or p_preferred_start is not null and (p_preferred_start<=now() or p_preferred_end<=p_preferred_start or p_preferred_end-p_preferred_start>interval '8 hours') then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,3));
 select * into s from public.ai_chat_sessions where id=p_session and user_id=actor for update;
 if not found or s.status='Closed' then raise exception 'SESSION_NOT_FOUND' using errcode='P0002'; end if;
 key:='handoff:'||s.id||':'||p_idempotency_key;
 select * into task from public.lead_tasks where idempotency_key=key;
 if found then
  if task.summary<>btrim(p_summary) or task.requested_start is distinct from p_preferred_start
     or task.requested_end is distinct from p_preferred_end then
    -- Replay pre-migration requests with their existing proposed appointment.
    if not exists(select 1 from public.appointments where idempotency_key=key
      and appointment_time is not distinct from p_preferred_start and ends_at is not distinct from p_preferred_end)
     or task.summary<>btrim(p_summary) then raise exception 'IDEMPOTENCY_CONFLICT' using errcode='40001'; end if;
  end if;
  return jsonb_build_object('task_id',task.id,'appointment_id',
    (select id from public.appointments where idempotency_key=key), 'status','Pending','replayed',true);
 end if;
 select * into cust from public.customers where auth_user_id=actor for update;
 if not found then
  profile:=pose_private.read_profile(); select * into a from auth.users where id=actor;
  v_phone:=profile->>'phone';
  if not coalesce((profile->>'phoneVerified')::boolean,false) or v_phone is null or v_phone !~ '^[+][1-9][0-9]{7,14}$' then raise exception 'PHONE_VERIFICATION_REQUIRED' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_phone,3));
  if exists(select 1 from public.customers c where ltrim(c.phone,'+')=ltrim(v_phone,'+') or c.auth_user_id=actor or v_phone like '+84%' and c.phone='0'||substring(v_phone from 4)) then raise exception 'IDENTITY_REVIEW_REQUIRED' using errcode='22023'; end if;
  insert into public.customers(full_name,phone,email,source,auth_user_id,phone_verified_at) values(profile->>'name',v_phone,a.email,'WebChat',actor,a.phone_confirmed_at) returning * into cust;
 end if;
 -- A stored chat signal can identify the subject; a suggestion alone is insufficient.
 select case when count(distinct property_id)=1 then min(property_id::text)::uuid end into prop
   from pose_private.lead_behavior_signals where user_id=actor and session_id=s.id;
 if prop is not null then select * into l from public.leads where id=pose_private.lead_for_property(cust.id,prop); end if;
 if l.id is not null then assignee:=pose_private.ai_lead_assignee(l.id); end if;
 insert into public.lead_tasks(lead_id,customer_id,property_id,kind,priority,assignee_id,summary,source,idempotency_key,
   requested_start,requested_end)
 values(l.id,cust.id,prop,'Handoff','High',assignee,btrim(p_summary),'AI',key,p_preferred_start,p_preferred_end) returning * into task;
 -- Preserve staff intake in the existing inbox without reopening the retired web form.
 if cust.phone~'^[+][1-9][0-9]{7,14}$' then
   insert into public.property_inquiries(user_id,source,property_id,property_name,customer_id,lead_id,name,phone,email,
     country,channel,preferred_time,message,status,phone_verified,consent,consent_evidence,request_key,payload_fingerprint,request_payload)
   values(actor,'CustomerWeb',prop,(select name from public.property_products where id=prop),cust.id,l.id,
     left(coalesce(nullif(trim(cust.full_name),''),'Khách hàng TERAVA'),80),cust.phone,coalesce(cust.email,''),
     'VN','Email',coalesce(to_char(p_preferred_start at time zone 'Asia/Ho_Chi_Minh','DD/MM/YYYY HH24:MI'),''),
     btrim(p_summary),case when cust.phone_verified_at is null then 'NeedsReview' else 'Received' end,
     cust.phone_verified_at is not null,'{"contact":true,"call":false,"ai":false,"transcript":false,"recording":false}',
     '[]',task.id,md5(key),jsonb_build_object('origin','AIHandoff','task_id',task.id));
 end if;
 update public.ai_chat_sessions set lead_id=coalesce(l.id,s.lead_id),status='HandedOff' where id=s.id;
 if l.id is not null then
   insert into public.lead_events(lead_id,actor_id,actor_kind,action,after_data)
   values(l.id,actor,'AI','handoff_requested',jsonb_build_object('task_id',task.id));
 end if;
 return jsonb_build_object('task_id',task.id,'appointment_id',null,'status','Pending','replayed',false);
end $$;

create or replace function pose_private.ai_read_session(p_session uuid,p_hash text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.ai_chat_sessions; actor uuid;
begin
 if auth.role()='service_role' then
  select * into s from public.ai_chat_sessions where id=p_session and user_id is null and guest_token_hash=p_hash;
 else
  actor:=pose_private.require_account(); select * into s from public.ai_chat_sessions where id=p_session and user_id=actor;
 end if;
 if s.id is null then raise exception 'SESSION_NOT_FOUND' using errcode='P0002'; end if;
 return (to_jsonb(s)-'guest_token_hash'-'user_id'-'lead_id') || jsonb_build_object('scoring',case when s.user_id is not null then (select jsonb_build_object('needs',l.needs,'verified',c.phone_verified_at is not null,'version',l.version,'interest_ids',pose_private.ai_interest_ids(l.id),'score_result',l.score_evidence,'property_id',l.property_id) from public.leads l join public.customers c on c.id=l.customer_id where l.id=s.lead_id and c.auth_user_id=s.user_id) else null end,'messages',coalesce((select jsonb_agg(to_jsonb(m)-'session_id' order by m.created_at,m.id) from public.ai_chat_messages m where m.session_id=s.id),'[]'));
end $$;

create or replace function pose_private.ai_score_context() returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=pose_private.require_account();
begin
 return (select jsonb_build_object('needs',l.needs,'verified',c.phone_verified_at is not null,'version',l.version,'interest_ids',pose_private.ai_interest_ids(l.id),'score_result',l.score_evidence) from public.leads l join public.customers c on c.id=l.customer_id where c.auth_user_id=actor and l.property_id is null and not l.archived and l.status not in ('CONVERTED','LOST'));
end $$;
create or replace function pose_private.ai_commit_chat(p_session uuid,p_user uuid,p_hash text,p_store boolean,p_message text,p_reply text,p_sources jsonb,p_actions jsonb,p_fields jsonb,p_score jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.ai_chat_sessions; a jsonb; before_needs jsonb; merged_needs jsonb; lead_version integer; needs_changed boolean:=false;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
 if p_message is null or char_length(p_message) not between 1 and 2000 or p_reply is null or char_length(p_reply) not between 1 and 8000 or p_store is null then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 select * into s from public.ai_chat_sessions where id=p_session for update;
 if found then if s.user_id is distinct from p_user or s.guest_token_hash is distinct from p_hash or s.status='Closed' or s.store_transcript<>p_store then raise exception 'SESSION_FORBIDDEN' using errcode='42501'; end if;
 else insert into public.ai_chat_sessions(id,user_id,guest_token_hash,store_transcript,lead_id) values(p_session,p_user,p_hash,p_store,(select l.id from public.leads l join public.customers c on c.id=l.customer_id where c.auth_user_id=p_user and l.property_id is null and not l.archived and l.status not in ('CONVERTED','LOST'))) returning * into s; end if;
 if s.lead_id is not null then select needs,version into before_needs,lead_version from public.leads where id=s.lead_id for update; end if;
 if s.user_id is null then p_message:=pose_private.ai_strip_phones(p_message); end if;
 if s.store_transcript then insert into public.ai_chat_messages(session_id,role,content,sources,blocked) values(s.id,'user',p_message,'[]',false),(s.id,'assistant',p_reply,p_sources,exists(select 1 from jsonb_array_elements(p_actions) x where x->>'decision'='blocked')); end if;
 for a in select * from jsonb_array_elements(p_actions) loop insert into public.ai_action_log(session_id,tool,args_hash,decision,reason,rule_version) values(s.id,a->>'tool',a->>'args_hash',a->>'decision',a->>'reason',a->>'rule_version'); end loop;
 update public.ai_chat_sessions set message_count=message_count+2,last_message_at=now(),property_ids=array(select distinct x from unnest(s.property_ids||array(select (v->>'id')::uuid from jsonb_array_elements(p_sources) v)) x limit 100),suggested_property_ids=array(select distinct x from unnest(s.suggested_property_ids||array(select (v->>'id')::uuid from jsonb_array_elements(p_sources) v)) x limit 20) where id=s.id;
 if s.lead_id is not null and s.store_transcript and p_fields<>'{}'::jsonb and exists(
   select 1 from public.leads where id=s.lead_id and (property_id is null or property_id::text=p_score->>'property_id')
 ) then
  merged_needs:=pose_private.ai_record_extraction(s.lead_id,'Chat',s.id,'needs.v1',p_fields,'chat-extract:'||s.id||':'||s.message_count);
  needs_changed:=exists(select 1 from jsonb_object_keys(p_fields) k where before_needs->k->'value' is distinct from merged_needs->k->'value');
 end if;
 if needs_changed and p_score is not null then
  if (p_score->>'needs_version')::integer is distinct from lead_version then raise exception 'VERSION_CONFLICT' using errcode='40001'; end if;
  perform pose_private.ai_apply_score(s.lead_id,p_score-'needs_version'-'property_id','chat-score:'||s.id||':'||s.message_count);
 end if;
 return jsonb_build_object('id',s.id,'message_count',s.message_count+2,'store_transcript',s.store_transcript);
end $$;
create or replace function pose_private.ai_pending_decide(p_action uuid,p_confirm boolean,p_consents jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=pose_private.require_account(); a public.ai_pending_actions; r jsonb; property_code text; prop uuid; c public.customers; lead_id uuid; phone text; purpose text; label text;
begin
 select * into a from public.ai_pending_actions where id=p_action and user_id=actor for update;
 if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
 if a.status='Confirmed' or a.status='Cancelled' or a.status='Failed' then return coalesce(a.result,jsonb_build_object('status',a.status)); end if;
 if a.expires_at<=now() then update public.ai_pending_actions set status='Expired',decided_at=now() where id=a.id; raise exception 'ACTION_EXPIRED' using errcode='P0003'; end if;
 if not p_confirm then update public.ai_pending_actions set status='Cancelled',decided_at=now(),result='{"status":"cancelled"}'::jsonb where id=a.id; return '{"status":"cancelled"}'::jsonb; end if;
 begin
  if a.tool='save_favorite' then
   property_code:=a.args->>'code';
   select pc.id into prop from public.property_public_catalog pc where pc.code=property_code and pc.publication='Published' limit 1;
   if prop is null then raise exception 'PROPERTY_NOT_FOUND' using errcode='P0002'; end if;
   r:=public.pose_set_favorite(prop,true);
  elsif a.tool='request_handoff' then
   r:=public.pose_ai_request_handoff(a.session_id,a.args->>'summary',null,null,'pending:'||a.id::text);
  else
   property_code:=nullif(a.args->>'code','');
   r:=public.pose_ai_request_handoff(a.session_id,'Đề nghị lịch xem'||coalesce(' '||property_code,''), (a.args->>'preferred_start')::timestamptz, coalesce((a.args->>'preferred_end')::timestamptz,(a.args->>'preferred_start')::timestamptz+interval '1 hour'),'pending:'||a.id::text);
  end if;
  if coalesce(p_consents->>'Call','false')='true' or coalesce(p_consents->>'AIVoice','false')='true' then
   select cu.* into c from public.customers cu where cu.auth_user_id=actor and cu.phone_verified_at is not null and cu.phone~'^[+][1-9][0-9]{7,14}$' for update;
   if c.id is not null then select l.id into lead_id from public.ai_chat_sessions s join public.leads l on l.id=s.lead_id where s.id=a.session_id and l.customer_id=c.id and not l.archived and l.status not in ('CONVERTED','LOST'); phone:=c.phone;
    foreach purpose in array array['Call','AIVoice'] loop if coalesce(p_consents->>purpose,'false')='true' then label:=case purpose when 'Call' then 'Đồng ý để chuyên viên gọi điện tư vấn' else 'Đồng ý trò chuyện với trợ lý AI qua điện thoại' end; insert into public.contact_consents(phone_e164,customer_id,lead_id,purpose,status,channel,source,evidence,policy_version,recorded_by) values(phone,c.id,lead_id,purpose,'Granted','Web','AI chat hand-off',a.id::text||': '||label,'contact.v1',actor); end if; end loop;
   end if;
  end if;
  update public.ai_pending_actions set status='Confirmed',decided_at=now(),result=r where id=a.id; return jsonb_build_object('status','confirmed','result',r);
 exception when others then update public.ai_pending_actions set status='Failed',decided_at=now(),result=jsonb_build_object('error',SQLERRM) where id=a.id; raise;
 end;
end $$;

-- The existing public RPC needs to reach its private implementation. The
-- implementation validates the active account and the action's owner.
create or replace function public.pose_ai_decide_pending(
  p_action uuid,p_confirm boolean,p_consents jsonb default '{}'::jsonb
) returns jsonb language sql security definer set search_path='' as $$
  select pose_private.ai_pending_decide(p_action,p_confirm,p_consents);
$$;
revoke all on function public.pose_ai_decide_pending(uuid,boolean,jsonb) from public,anon;
grant execute on function public.pose_ai_decide_pending(uuid,boolean,jsonb) to authenticated;

create or replace function pose_private.lead_selected(p_lead uuid) returns uuid
language sql stable security definer set search_path='' as $$
  -- Bot citations (ai_chat_sessions.property_ids) are deliberately not selections.
  select coalesce(property_id,nullif(needs->'management'->>'selected_property_id','')::uuid)
  from public.leads where id=p_lead;
$$;
create or replace function pose_private.lead_item(p_lead uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select to_jsonb(l)||jsonb_build_object(
    'origin_property',(select jsonb_build_object('id',p.id,'name',p.name,'code',p.code) from public.property_products p where p.id=l.property_id),
    'customer',jsonb_build_object('id',c.id,'full_name',c.full_name,'phone',c.phone,
      'email',c.email,'phone_verified_at',c.phone_verified_at),
    'assignment',(select to_jsonb(a)||jsonb_build_object('sales_name',u.full_name,
      'accepted',pose_private.lead_is_accepted(a.id),
      'sales_valid',pose_private.lead_sales_valid(a.sales_id))
      from public.lead_assignments a join public.users u on u.id=a.sales_id
      where a.lead_id=l.id and a.is_active limit 1),
    'routing',(select after_data from public.lead_events where lead_id=l.id
      and action in ('lead_route_evaluated','m04_route_evaluated') order by created_at desc,id desc limit 1)
  ) from public.leads l join public.customers c on c.id=l.customer_id where l.id=p_lead;
$$;

-- The booked consultant can manage a customer booking before or after the Agent links a lead.
create or replace function pose_private.appointment_visible(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  -- Appointments booked through the AI chat (source AI/User) are managed here too, once they have a Lead and a Sales.
  select exists(select 1 from public.appointments ap where ap.id=p_id and ap.source in ('Sales','Admin','AI','User')
    and (ap.lead_id is not null and ap.sales_id is not null or ap.source in ('AI','User'))
    and (pose_private.lead_staff()='Admin' or (ap.sales_id=pose_private.lead_directory() and (
      ap.lead_id is null and ap.source in ('AI','User') or
      exists(select 1 from public.lead_assignments a where a.lead_id=ap.lead_id and a.is_active and a.sales_id=ap.sales_id)
      or ap.source in ('AI','User') and exists(select 1 from public.leads l
        where l.id=ap.lead_id and l.property_id=ap.property_id and l.customer_id=ap.customer_id)
    ))));

$$;
create or replace function pose_private.appointment_item(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select to_jsonb(ap)-'created_by'-'idempotency_key'-'payload_fingerprint'-'appointment_time'||jsonb_build_object(
    'title',coalesce(nullif(btrim(ap.title),''),case when ap.source in ('AI','User') then left('Xem nhà: '||coalesce(p.name,'bất động sản khách chọn'),200) else 'Lịch hẹn chưa có tiêu đề' end),'starts_at',ap.appointment_time,
    'location',coalesce(ap.location,''),'notes',coalesce(ap.notes,''),'result',coalesce(ap.result,''),'cancel_reason',coalesce(ap.cancel_reason,''),
    'updated_at',coalesce(ap.updated_at,ap.created_at),'needs_details',not pose_private.appointment_ready(ap.id),
    'customer',jsonb_build_object('id',c.id,'name',c.full_name,'phone',c.phone,'email',c.email),
    'sales_name',u.full_name,'lead_status',l.status,'lead_archived',l.archived,
    'property',case when p.id is not null then jsonb_build_object('id',p.id,'code',p.code,'name',p.name,'location',p.location) end,
    -- An open appointment that still needs details (e.g. booked by AI chat) can be managed so Sales can complete it.
    'can_manage',pose_private.lead_staff()='Admin' or (ap.status in ('SCHEDULED','CONFIRMED')
      and (l.id is null or (not l.archived and l.status not in ('CONVERTED','LOST')))
      and pose_private.appointment_visible(ap.id)))
  from public.appointments ap left join public.leads l on l.id=ap.lead_id
  join public.customers c on c.id=coalesce(l.customer_id,ap.customer_id) left join public.users u on u.id=ap.sales_id
  left join public.property_products p on p.id=ap.property_id where ap.id=p_id;
$$;
create or replace function pose_private.appointment_list(p_filters jsonb,p_page integer,p_size integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare staff_role text:=pose_private.lead_staff(); items jsonb; total integer;
begin
  perform pose_private.appointment_filters(p_filters,p_page,p_size);
  with filtered as materialized (
    select ap.* from public.appointments ap left join public.leads l on l.id=ap.lead_id
    join public.customers c on c.id=coalesce(l.customer_id,ap.customer_id)
    where pose_private.appointment_visible(ap.id)
      and (not p_filters ? 'q' or position(pose_private.lead_fold(p_filters->>'q') in pose_private.lead_fold(c.full_name||' '||coalesce(c.phone,'')||' '||coalesce(c.email,'')||' '||coalesce(ap.title,'')))>0)
      and (not p_filters ? 'status' or ap.status::text=p_filters->>'status' or p_filters->>'status'='SCHEDULED' and ap.status='CONFIRMED')
      and (not p_filters ? 'sales_id' or ap.sales_id=(p_filters->>'sales_id')::uuid)
      and (not p_filters ? 'lead_id' or ap.lead_id=(p_filters->>'lead_id')::uuid)
      and (not p_filters ? 'date_from' or ap.appointment_time>=((p_filters->>'date_from')::date::timestamp at time zone 'Asia/Ho_Chi_Minh'))
      and (not p_filters ? 'date_to' or ap.appointment_time<(((p_filters->>'date_to')::date+1)::timestamp at time zone 'Asia/Ho_Chi_Minh'))
  )
  select (select count(*) from filtered),(select coalesce(jsonb_agg(pose_private.appointment_item(x.id) order by x.appointment_time,x.id),'[]')
    from (select * from filtered order by appointment_time,id limit p_size offset (p_page-1)*p_size) x) into total,items;
  return jsonb_build_object('items',items,'total',total,'page',p_page,'pageSize',p_size,'role',staff_role);
end $$;
create or replace function pose_private.appointment_mutate(p_id uuid,p_version integer,p_action text,p_data jsonb,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  staff_role text:=pose_private.lead_staff(); actor uuid:=auth.uid(); directory uuid:=pose_private.lead_directory();
  ap public.appointments; previous jsonb; l public.leads; target_sales uuid; chosen_sales uuid; prop uuid;
  start_time timestamptz; end_time timestamptz; fingerprint text; request_id text; keys text[];
begin
  p_reason:=btrim(coalesce(p_reason,''));
  if p_action is null or p_action not in ('create','edit','reschedule','complete','cancel','correct') or char_length(p_reason)>1000 then raise exception 'APPOINTMENT_INVALID_INPUT' using errcode='22023'; end if;
  if (p_action in ('reschedule','cancel','correct') or (staff_role='Admin' and p_action<>'create')) and char_length(p_reason)<3 then raise exception 'APPOINTMENT_REASON_REQUIRED' using errcode='22023'; end if;
  if p_action='correct' and staff_role<>'Admin' then raise exception 'APPOINTMENT_FORBIDDEN' using errcode='42501'; end if;
  if p_action='create' and staff_role<>'Admin' and p_data ? 'sales_id' then raise exception 'APPOINTMENT_FORBIDDEN' using errcode='42501'; end if;
  keys:=case p_action
    when 'create' then array['lead_id','title','starts_at','ends_at','channel','location','property_id','notes','request_key']||case when staff_role='Admin' then array['sales_id'] else array[]::text[] end
    when 'edit' then array['title','channel','location','property_id','notes']
    when 'reschedule' then array['starts_at','ends_at']
    when 'complete' then array['result']
    when 'cancel' then array[]::text[]
    else array['title','starts_at','ends_at','channel','location','property_id','notes','status','result','cancel_reason'] end;
  perform pose_private.appointment_validate(p_data,keys);
  if p_action='create' then
    if p_id is not null or p_version is not null or p_data->>'lead_id' is null or p_data->>'request_key' is null then raise exception 'APPOINTMENT_INVALID_INPUT' using errcode='22023'; end if;
    perform (p_data->>'request_key')::uuid;
    perform pose_private.lead_access((p_data->>'lead_id')::uuid);
    fingerprint:=md5((p_data-'request_key')::text||p_reason); request_id:='manual:'||actor::text||':'||(p_data->>'request_key');
    perform pg_advisory_xact_lock(hashtextextended(actor::text||(p_data->>'request_key'),740009));
    select * into ap from public.appointments where idempotency_key=request_id;
    if found then
      if ap.created_by is distinct from actor or ap.payload_fingerprint is distinct from fingerprint then raise exception 'APPOINTMENT_IDEMPOTENCY_CONFLICT' using errcode='40001'; end if;
      if not pose_private.appointment_visible(ap.id) then raise exception 'APPOINTMENT_FORBIDDEN' using errcode='42501'; end if;
      return jsonb_build_object('item',pose_private.appointment_item(ap.id));
    end if;
    select * into l from public.leads where id=(p_data->>'lead_id')::uuid for share;
    select a.sales_id into target_sales from public.lead_assignments a where a.lead_id=l.id and a.is_active for update;
    chosen_sales:=case when staff_role='Admin' and p_data ? 'sales_id' then nullif(p_data->>'sales_id','')::uuid end;
    if chosen_sales is not null and not pose_private.lead_sales_valid(chosen_sales) then raise exception 'APPOINTMENT_NO_SALES' using errcode='22023'; end if;
    if chosen_sales is not null and chosen_sales is distinct from target_sales then
      if char_length(p_reason)<3 then raise exception 'APPOINTMENT_REASON_REQUIRED' using errcode='22023'; end if;
      if target_sales is not null then
        update public.lead_assignments set is_active=false where lead_id=l.id and is_active;
        insert into public.lead_events(lead_id,actor_id,actor_kind,action,reason,before_data,after_data)
          values(l.id,actor,staff_role,'lead_unassigned',p_reason,jsonb_build_object('sales_id',target_sales),jsonb_build_object('sales_id',chosen_sales));
      end if;
      perform pose_private.lead_assign(l.id,chosen_sales,(p_data->>'property_id')::uuid,actor,staff_role,coalesce(nullif(p_reason,''),'Phân công khi tạo lịch hẹn'),false);
      target_sales:=chosen_sales;
    end if;
    if target_sales is null or not pose_private.lead_sales_valid(target_sales) then raise exception 'APPOINTMENT_NO_SALES' using errcode='22023'; end if;
    if staff_role='Sales' and target_sales is distinct from directory then raise exception 'APPOINTMENT_FORBIDDEN' using errcode='42501'; end if;
    if (l.archived or l.status in ('CONVERTED','LOST')) then
      if staff_role='Sales' then raise exception 'APPOINTMENT_LEAD_LOCKED' using errcode='55000'; end if;
      if char_length(p_reason)<3 then raise exception 'APPOINTMENT_REASON_REQUIRED' using errcode='22023'; end if;
    end if;
    ap.lead_id:=l.id; ap.customer_id:=l.customer_id; ap.sales_id:=target_sales; ap.source:=staff_role; ap.status:='SCHEDULED'; ap.result:=''; ap.cancel_reason:='';
  else
    if p_id is null or p_version is null or p_version<0 then raise exception 'APPOINTMENT_INVALID_INPUT' using errcode='22023'; end if;
    if not pose_private.appointment_visible(p_id) then raise exception 'APPOINTMENT_NOT_FOUND' using errcode='P0002'; end if;
    select * into ap from public.appointments where id=p_id for update;
    if not pose_private.appointment_visible(ap.id) then raise exception 'APPOINTMENT_NOT_FOUND' using errcode='P0002'; end if;
    select * into l from public.leads where id=ap.lead_id for share;
    perform 1 from public.lead_assignments a where a.lead_id=l.id and a.is_active and a.sales_id=ap.sales_id for share;
    if staff_role='Sales' and (ap.sales_id is distinct from directory or (not found and ap.source not in ('AI','User'))) then raise exception 'APPOINTMENT_FORBIDDEN' using errcode='42501'; end if;
    if staff_role='Sales' and (l.archived or l.status in ('CONVERTED','LOST')) then raise exception 'APPOINTMENT_LEAD_LOCKED' using errcode='55000'; end if;
    if staff_role='Sales' and ap.status not in ('SCHEDULED','CONFIRMED') then raise exception 'APPOINTMENT_LOCKED' using errcode='55000'; end if;
    if ap.version<>p_version then raise exception 'APPOINTMENT_VERSION_CONFLICT' using errcode='40001'; end if;
    if ap.status not in ('SCHEDULED','CONFIRMED') and p_action<>'correct' then raise exception 'APPOINTMENT_LOCKED' using errcode='55000'; end if;
    if not pose_private.appointment_ready(ap.id) and p_action not in ('edit','cancel','correct') then raise exception 'APPOINTMENT_INCOMPLETE' using errcode='55000'; end if;
    previous:=to_jsonb(ap)-'payload_fingerprint'-'idempotency_key'||jsonb_build_object('starts_at',ap.appointment_time);
    ap.notes:=coalesce(ap.notes,''); ap.location:=coalesce(ap.location,''); ap.result:=coalesce(ap.result,''); ap.cancel_reason:=coalesce(ap.cancel_reason,'');
  end if;
  if p_action in ('create','edit','correct') then
    prop:=(p_data->>'property_id')::uuid;
    if l.property_id is not null and prop is not null and prop is distinct from l.property_id
      or p_action<>'create' and ap.source in ('AI','User') and (l.property_id is not null or ap.lead_id is null)
        and prop is distinct from ap.property_id then
      raise exception 'APPOINTMENT_PROPERTY_FORBIDDEN' using errcode='42501';
    end if;
    if prop is not null and (p_action='create' or prop is distinct from ap.property_id) then
      perform 1 from public.property_sales_owners o join public.property_products p on p.id=o.property_id where o.property_id=prop and o.sales_id=ap.sales_id for share of o,p;
      if not found then raise exception 'APPOINTMENT_PROPERTY_FORBIDDEN' using errcode='42501'; end if;
    end if;
    ap.title:=btrim(p_data->>'title'); ap.channel:=p_data->>'channel'; ap.location:=btrim(p_data->>'location'); ap.notes:=btrim(p_data->>'notes'); ap.property_id:=coalesce(prop,l.property_id);
  end if;
  if p_action in ('create','reschedule','correct') then
    start_time:=(p_data->>'starts_at')::timestamptz; end_time:=(p_data->>'ends_at')::timestamptz;
    if not isfinite(start_time) or not isfinite(end_time) or end_time<=start_time then raise exception 'APPOINTMENT_INVALID_TIME' using errcode='22023'; end if;
    if (p_action='create' or (p_action='reschedule' and staff_role='Sales')) and start_time<=now() then raise exception 'APPOINTMENT_FUTURE_REQUIRED' using errcode='22023'; end if;
    ap.appointment_time:=start_time; ap.ends_at:=end_time;
  end if;
  if p_action='complete' then if staff_role='Sales' and clock_timestamp()<ap.appointment_time then raise exception 'APPOINTMENT_NOT_STARTED' using errcode='55000'; end if; ap.status:='COMPLETED'; ap.result:=btrim(p_data->>'result'); ap.cancel_reason:='';
  elsif p_action='cancel' then ap.status:='CANCELLED'; ap.cancel_reason:=p_reason; ap.result:='';
  elsif p_action='correct' then ap.status:=p_data->>'status'; ap.result:=btrim(p_data->>'result'); ap.cancel_reason:=btrim(p_data->>'cancel_reason'); end if;
  if ap.status is null or ap.status not in ('SCHEDULED','CONFIRMED','COMPLETED','CANCELLED') or ap.result is null or ap.cancel_reason is null or char_length(ap.result)>3000 or char_length(ap.cancel_reason)>1000 or (ap.status='COMPLETED' and (char_length(ap.result)<3 or ap.cancel_reason<>'')) or (ap.status='CANCELLED' and (char_length(ap.cancel_reason)<3 or ap.result<>'')) or (ap.status in ('SCHEDULED','CONFIRMED') and (ap.result<>'' or ap.cancel_reason<>'')) then raise exception 'APPOINTMENT_INVALID_RESULT' using errcode='22023'; end if;
  if ap.sales_id is not null then
    insert into pose_private.appointment_calendars(sales_id,revision) values(ap.sales_id,1)
    on conflict(sales_id) do update set revision=pose_private.appointment_calendars.revision+1;
  end if;
  if (p_action='create' or (p_action='reschedule' and staff_role='Sales')) and ap.appointment_time<=clock_timestamp() then raise exception 'APPOINTMENT_FUTURE_REQUIRED' using errcode='22023'; end if;
  if p_action='create' then
    insert into public.appointments(lead_id,customer_id,sales_id,property_id,title,appointment_time,ends_at,channel,location,notes,status,source,result,cancel_reason,created_by,idempotency_key,payload_fingerprint,updated_at) values(ap.lead_id,ap.customer_id,ap.sales_id,ap.property_id,ap.title,ap.appointment_time,ap.ends_at,ap.channel,ap.location,ap.notes,'SCHEDULED',staff_role,'','',actor,request_id,fingerprint,now()) returning * into ap;
  else
    update public.appointments set property_id=ap.property_id,title=ap.title,appointment_time=ap.appointment_time,ends_at=ap.ends_at,channel=ap.channel,location=ap.location,notes=ap.notes,status=ap.status,result=ap.result,cancel_reason=ap.cancel_reason,version=version+1,updated_at=now() where id=p_id returning * into ap;
  end if;
  insert into public.appointment_events(appointment_id,actor_id,actor_role,action,reason,before_data,after_data) values(ap.id,actor,staff_role,p_action,p_reason,previous,to_jsonb(ap)-'payload_fingerprint'-'idempotency_key'||jsonb_build_object('starts_at',ap.appointment_time));
  return jsonb_build_object('item',pose_private.appointment_item(ap.id));
end $$;

-- Retire new website inquiries at the RPC boundary. Historical lists and Admin
-- inbox access keep their existing grants.
revoke execute on function public.pose_submit_inquiry(jsonb,uuid) from public,anon,authenticated,service_role;
revoke execute on function public.pose_submit_browser_inquiry(jsonb,uuid,text) from public,anon,authenticated,service_role;
revoke execute on function public.pose_confirm_inquiry(uuid) from public,anon,authenticated,service_role;
revoke execute on function pose_private.submit_inquiry(jsonb,uuid) from public,anon,authenticated,service_role;
revoke execute on function pose_private.submit_browser_inquiry(jsonb,uuid,text) from public,anon,authenticated,service_role;
revoke execute on function pose_private.confirm_inquiry(uuid) from public,anon,authenticated,service_role;

commit;
