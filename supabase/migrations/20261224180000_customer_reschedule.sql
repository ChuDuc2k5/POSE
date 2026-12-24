begin;

-- Lets a customer move their own upcoming viewing. The advisor stays the same,
-- so only that advisor's free hours are offered.
create or replace function pose_private.customer_appointment_movable(p_appointment public.appointments)
returns boolean language sql stable set search_path='' as $$
  select p_appointment.appointment_time > now()
    and p_appointment.status in ('SCHEDULED','CONFIRMED');
$$;
revoke all on function pose_private.customer_appointment_movable(public.appointments)
  from public,anon,authenticated;

create or replace function pose_private.customer_appointment_advisor_ready(p_sales uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select p_sales is null or exists(
    select 1 from public.users u
    where u.id=p_sales and u.role='Sales' and u.account_status='active');
$$;
revoke all on function pose_private.customer_appointment_advisor_ready(uuid)
  from public,anon,authenticated;

create or replace function public.pose_customer_appointment_slots(p_id uuid,p_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=pose_private.require_customer();
  a public.appointments;
  today date:=(now() at time zone 'Asia/Ho_Chi_Minh')::date;
  length interval;
  slots jsonb;
begin
  if p_date is null or p_date<today or p_date>today+30 then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  select ap.* into a from public.appointments ap
  join public.customers c on c.id=ap.customer_id
  where ap.id=p_id and c.auth_user_id=uid;
  if not found then
    raise exception 'NOT_FOUND' using errcode='P0002';
  end if;
  if not pose_private.customer_appointment_movable(a) then
    raise exception 'NOT_RESCHEDULABLE' using errcode='P0003';
  end if;
  if not pose_private.customer_appointment_advisor_ready(a.sales_id) then
    raise exception 'SALES_NOT_AVAILABLE' using errcode='22023';
  end if;
  length:=least(coalesce(a.ends_at-a.appointment_time,interval '1 hour'),interval '2 hours');
  select jsonb_agg(jsonb_build_object(
    'start',to_char(s.starts at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS".000Z"'),
    'end',to_char((s.starts+length) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS".000Z"'),
    'available',s.starts>=now()+interval '1 hour'
      and s.starts<>a.appointment_time
      and (a.sales_id is null or not exists(
        select 1 from public.appointments busy
        where busy.sales_id=a.sales_id and busy.id<>a.id
          and busy.status in ('SCHEDULED','CONFIRMED')
          and busy.appointment_time<s.starts+length
          and coalesce(busy.ends_at,busy.appointment_time+interval '1 hour')>s.starts))
  ) order by s.starts) into slots
  from (
    select (p_date+make_interval(hours=>h)) at time zone 'Asia/Ho_Chi_Minh' as starts
    from generate_series(8,17) h
  ) s;
  return jsonb_build_object('date',p_date,'slots',slots);
end $$;

create or replace function public.pose_customer_appointment_reschedule(
  p_id uuid,p_start timestamptz,p_from timestamptz
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=pose_private.require_customer();
  a public.appointments;
  moved public.appointments;
  local_start timestamp:=p_start at time zone 'Asia/Ho_Chi_Minh';
begin
  if p_id is null or p_start is null or p_from is null or not isfinite(p_start) then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  select ap.* into a from public.appointments ap
  join public.customers c on c.id=ap.customer_id
  where ap.id=p_id and c.auth_user_id=uid for update of ap;
  if not found then
    raise exception 'NOT_FOUND' using errcode='P0002';
  end if;
  if not pose_private.customer_appointment_movable(a) then
    raise exception 'NOT_RESCHEDULABLE' using errcode='P0003';
  end if;
  -- A repeated request after a lost reply must not fail or notify twice.
  if a.appointment_time=p_start then
    return public.pose_customer_appointment_detail(p_id);
  end if;
  if a.appointment_time<>p_from then
    raise exception 'APPOINTMENT_CHANGED' using errcode='40001';
  end if;
  if p_start<now()+interval '1 hour'
    or local_start::date>(now() at time zone 'Asia/Ho_Chi_Minh')::date+30
    or extract(hour from local_start) not between 8 and 17
    or date_trunc('hour',local_start)<>local_start then
    raise exception 'TIME_WINDOW_INVALID' using errcode='22023';
  end if;
  if not pose_private.customer_appointment_advisor_ready(a.sales_id) then
    raise exception 'SALES_NOT_AVAILABLE' using errcode='22023';
  end if;
  perform set_config('pose.notification_actor','User',true);
  -- The schedule guard trigger refuses a time the advisor no longer has free.
  -- A confirmed visit goes back to waiting: the advisor confirmed another time.
  update public.appointments set
    appointment_time=p_start,
    ends_at=p_start+least(coalesce(a.ends_at-a.appointment_time,interval '1 hour'),interval '2 hours'),
    status='SCHEDULED',version=version+1,updated_at=now()
  where id=p_id returning * into moved;
  insert into public.appointment_events(
    appointment_id,actor_id,actor_role,action,reason,before_data,after_data
  ) values(
    p_id,uid,'User','reschedule','Khách hàng đổi lịch',
    to_jsonb(a)-'payload_fingerprint'-'idempotency_key'||jsonb_build_object('starts_at',a.appointment_time),
    to_jsonb(moved)-'payload_fingerprint'-'idempotency_key'||jsonb_build_object('starts_at',moved.appointment_time)
  );
  return public.pose_customer_appointment_detail(p_id);
end $$;

revoke all on function public.pose_customer_appointment_slots(uuid,date),
  public.pose_customer_appointment_reschedule(uuid,timestamptz,timestamptz) from public,anon;
grant execute on function public.pose_customer_appointment_slots(uuid,date),
  public.pose_customer_appointment_reschedule(uuid,timestamptz,timestamptz) to authenticated;

-- Same trigger function as before, plus: a move made by the customer tells the
-- advisor instead of the customer.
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
  elsif tg_op='UPDATE' and new.appointment_time is distinct from old.appointment_time and actor='User' then
    perform pose_private.create_notification(sales_user,'appointment','Khách hàng đã dời lịch hẹn',
      property_name||' · '||to_char(old.appointment_time at time zone 'Asia/Ho_Chi_Minh','HH24:MI DD/MM/YYYY')||' → '||local_time,
      jsonb_build_object('screen','appointment','id',new.id),'appointment-sales-rescheduled:'||new.id||':'||new.version);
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

-- The reminder key now carries the time, so a moved visit is reminded again.
create or replace function pose_private.notification_reminders(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  insert into public.notifications(user_id,kind,title,body,data,dedupe_key)
   select recipient.user_id,'appointment','Nhắc lịch hẹn',
     pose_private.notification_property_name(a.property_id)||' lúc '||
     to_char(a.appointment_time at time zone 'Asia/Ho_Chi_Minh','HH24:MI DD/MM/YYYY'),
    jsonb_build_object('screen','appointment','id',a.id),'appointment-reminder:'||a.id||':'||recipient.user_id||':'||extract(epoch from a.appointment_time)::bigint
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

commit;
