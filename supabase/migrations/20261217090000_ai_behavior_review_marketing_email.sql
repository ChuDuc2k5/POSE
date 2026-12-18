begin;

-- Apply after 20261211090000_proactive_leads_require_contact_phone.sql.
-- 1. The AI agent reviews behaviour from 40 points before a Lead is created.
--    A booking still creates the Lead immediately; when the model has not
--    answered for 10 minutes the 60-point rule applies as a fallback.
-- 2. The review stores an interest profile; customers who opt in to
--    marketing email receive matching listings (instant + weekly digest).

create table pose_private.lead_behavior_reviews (
  user_id uuid not null references auth.users(id) on delete cascade,
  property_id uuid not null references public.property_products(id) on delete cascade,
  status text not null check (status in ('Pending','Approved','Declined','Fallback')),
  score integer not null check (score between 0 and 100),
  signals jsonb not null default '{}',
  requested_at timestamptz not null,
  claimed_at timestamptz,
  decided_at timestamptz,
  decision jsonb,
  primary key (user_id,property_id)
);
create index lead_behavior_reviews_pending_idx on pose_private.lead_behavior_reviews(requested_at) where status='Pending';

create table pose_private.customer_interest_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  profile jsonb not null,
  source text not null check (source in ('AI')),
  updated_at timestamptz not null
);

create table pose_private.marketing_email_permissions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled_at timestamptz not null,
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  last_digest_at timestamptz
);

create table pose_private.marketing_property_events (
  id bigint generated always as identity primary key,
  property_id uuid not null references public.property_products(id) on delete cascade,
  kind text not null check (kind in ('New','PriceDrop')),
  created_at timestamptz not null default clock_timestamp(),
  processed_at timestamptz
);
create index marketing_property_events_open_idx on pose_private.marketing_property_events(id) where processed_at is null;

create table pose_private.marketing_email_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('Instant','Digest')),
  reason text not null check (reason in ('New','PriceDrop','Digest')),
  property_ids uuid[] not null check (cardinality(property_ids) between 1 and 5),
  status text not null default 'Pending' check (status in ('Pending','Sending','Sent','Failed','Cancelled')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default clock_timestamp(),
  claimed_at timestamptz,
  sent_at timestamptz
);
create index marketing_email_outbox_open_idx on pose_private.marketing_email_outbox(created_at) where status in ('Pending','Sending');
create index marketing_email_outbox_user_idx on pose_private.marketing_email_outbox(user_id,kind,created_at desc);

-- A listing is offered to a customer at most once.
create table pose_private.marketing_sent_properties (
  user_id uuid not null references auth.users(id) on delete cascade,
  property_id uuid not null references public.property_products(id) on delete cascade,
  outbox_id uuid not null references pose_private.marketing_email_outbox(id) on delete cascade,
  primary key (user_id,property_id)
);

alter table pose_private.lead_behavior_reviews enable row level security;
alter table pose_private.customer_interest_profiles enable row level security;
alter table pose_private.marketing_email_permissions enable row level security;
alter table pose_private.marketing_property_events enable row level security;
alter table pose_private.marketing_email_outbox enable row level security;
alter table pose_private.marketing_sent_properties enable row level security;
revoke all on pose_private.lead_behavior_reviews,pose_private.customer_interest_profiles,
  pose_private.marketing_email_permissions,pose_private.marketing_property_events,
  pose_private.marketing_email_outbox,pose_private.marketing_sent_properties
  from public,anon,authenticated;

-- ---------------------------------------------------------------------------
-- Interest profile helpers
-- ---------------------------------------------------------------------------

create function pose_private.interest_profile_valid(p jsonb) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(jsonb_typeof(p)='object'
    and not exists(select 1 from jsonb_object_keys(p) k
      where k not in ('property_types','locations','transaction_type','price_min','price_max','bedrooms','summary'))
    and jsonb_typeof(p->'property_types')='array' and jsonb_array_length(p->'property_types')<=6
    and not exists(select 1 from jsonb_array_elements(p->'property_types') v
      where jsonb_typeof(v)<>'string' or v#>>'{}' not in ('Apartment','House','Land','Villa','Office','Shop'))
    and jsonb_typeof(p->'locations')='array' and jsonb_array_length(p->'locations')<=5
    and not exists(select 1 from jsonb_array_elements(p->'locations') v
      where jsonb_typeof(v)<>'string' or char_length(btrim(v#>>'{}')) not between 2 and 100)
    and coalesce(jsonb_typeof(p->'transaction_type'),'null') in ('null','string')
    and coalesce(p->>'transaction_type','Sale') in ('Sale','Rent')
    and coalesce(jsonb_typeof(p->'price_min'),'null') in ('null','number')
    and coalesce(jsonb_typeof(p->'price_max'),'null') in ('null','number')
    and coalesce((p->>'price_min')::numeric,0)>=0
    and coalesce((p->>'price_max')::numeric,0)>=0
    and coalesce((p->>'price_min')::numeric,0)<=coalesce((p->>'price_max')::numeric,'Infinity'::numeric)
    and coalesce(jsonb_typeof(p->'bedrooms'),'null') in ('null','number')
    and coalesce((p->>'bedrooms')::numeric,0) between 0 and 100
    and coalesce(jsonb_typeof(p->'summary'),'null') in ('null','string')
    and char_length(coalesce(p->>'summary',''))<=300,false);
$$;

-- Deterministic profile from the last 14 days, used until the AI has written one.
create function pose_private.customer_rule_profile(p_user uuid) returns jsonb
language sql stable set search_path='' as $$
  with seen as (
    select distinct p.id,p.property_type,p.transaction_type,p.location,p.price
    from pose_private.lead_behavior_signals s join public.property_products p on p.id=s.property_id
    where s.user_id=p_user and s.occurred_at>=now()-interval '14 days'
  )
  select case when count(*)=0 then null else jsonb_build_object(
    'property_types',coalesce(jsonb_agg(distinct property_type) filter (where property_type is not null),'[]'),
    'locations',coalesce(jsonb_agg(distinct btrim(split_part(location,',',1)))
      filter (where char_length(btrim(split_part(location,',',1)))>=2),'[]'),
    'transaction_type',case when count(distinct transaction_type)=1 then min(transaction_type) end,
    'price_min',min(price),'price_max',max(price),'bedrooms',null,'summary',null) end
  from seen;
$$;

create function pose_private.marketing_profile(p_user uuid) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(
    (select profile from pose_private.customer_interest_profiles
      where user_id=p_user and updated_at>=now()-interval '30 days'),
    pose_private.customer_rule_profile(p_user));
$$;

-- Returns null when the listing fails a stated preference; otherwise a match strength.
create function pose_private.marketing_match(p_profile jsonb,p_type text,p_location text,p_price numeric,
  p_transaction text,p_bedrooms integer) returns integer
language plpgsql immutable set search_path='' as $$
declare points integer:=0; types jsonb; locs jsonb;
begin
  if p_profile is null then return null; end if;
  types:=coalesce(p_profile->'property_types','[]'); locs:=coalesce(p_profile->'locations','[]');
  if jsonb_array_length(types)>0 then
    if not types ? coalesce(p_type,'') then return null; end if;
    points:=points+2;
  end if;
  if jsonb_array_length(locs)>0 then
    if not exists(select 1 from jsonb_array_elements_text(locs) w
      where char_length(btrim(w))>=2 and position(lower(btrim(w)) in lower(coalesce(p_location,'')))>0) then return null; end if;
    points:=points+2;
  end if;
  if p_profile->>'transaction_type' is not null and p_transaction is distinct from p_profile->>'transaction_type' then
    return null;
  end if;
  if p_profile->>'price_min' is not null or p_profile->>'price_max' is not null then
    if p_price is null
      or p_price<coalesce((p_profile->>'price_min')::numeric,0)*0.9
      or p_price>coalesce((p_profile->>'price_max')::numeric,'Infinity'::numeric)*1.1 then return null; end if;
    points:=points+2;
  end if;
  if p_profile->>'bedrooms' is not null and p_bedrooms is not null
    and abs(p_bedrooms-(p_profile->>'bedrooms')::numeric)<=1 then points:=points+1; end if;
  -- At least two stated preferences must match.
  return case when points>=4 then points end;
end $$;

-- ---------------------------------------------------------------------------
-- AI review gate
-- ---------------------------------------------------------------------------

create function pose_private.lead_behavior_gate(p_user uuid,p_property uuid,p_score jsonb,p_now timestamptz) returns boolean
language plpgsql set search_path='' as $$
declare points integer:=coalesce((p_score->>'score')::integer,0); r pose_private.lead_behavior_reviews;
begin
  if points<40 then return false; end if;
  -- A booking is an explicit request; it never waits for the model.
  if coalesce(p_score->'signals','{}') ? 'booking' then return true; end if;
  select * into r from pose_private.lead_behavior_reviews where user_id=p_user and property_id=p_property for update;
  if found and r.status in ('Approved','Fallback') and r.decided_at>=p_now-interval '14 days' then return true; end if;
  if found and r.status='Declined' and r.decided_at>=p_now-interval '14 days' and points<=r.score then return false; end if;
  if found and r.status='Pending' then
    if p_now-r.requested_at>=interval '10 minutes' and points>=60 then
      update pose_private.lead_behavior_reviews set status='Fallback',decided_at=p_now,score=points,signals=p_score->'signals',
        decision=jsonb_build_object('create',true,'reason','AI chưa phản hồi; áp dụng ngưỡng 60 điểm.','model',null)
        where user_id=p_user and property_id=p_property;
      return true;
    end if;
    update pose_private.lead_behavior_reviews set score=points,signals=coalesce(p_score->'signals','{}')
      where user_id=p_user and property_id=p_property;
    return false;
  end if;
  -- New evidence (or no review yet): ask the agent.
  insert into pose_private.lead_behavior_reviews(user_id,property_id,status,score,signals,requested_at)
  values(p_user,p_property,'Pending',points,coalesce(p_score->'signals','{}'),p_now)
  on conflict(user_id,property_id) do update set status='Pending',score=excluded.score,signals=excluded.signals,
    requested_at=excluded.requested_at,claimed_at=null,decided_at=null,decision=null;
  return false;
end $$;

create or replace function pose_private.lead_behavior_evaluate(p_user uuid,p_property uuid,p_now timestamptz) returns void
language plpgsql set search_path='' as $$
declare score jsonb; points integer; next_check timestamptz; identity record; customer public.customers;
  lead public.leads; v_lead_id uuid; did_create boolean:=false; qualifies boolean; review pose_private.lead_behavior_reviews;
begin
  if not exists(select 1 from pose_private.lead_behavior_permissions where user_id=p_user) then
    delete from pose_private.lead_behavior_queue where user_id=p_user and property_id=p_property;
    return;
  end if;
  score:=pose_private.lead_behavior_score(p_user,p_property,p_now);
  points:=(score->>'score')::integer;
  next_check:=(score->>'expires')::timestamptz;
  -- An open Lead for this listing needs no new decision; the agent is only asked before creation.
  if exists(select 1 from public.leads l join public.customers c on c.id=l.customer_id
    where c.auth_user_id=p_user and l.property_id=p_property and not l.archived and l.status not in ('CONVERTED','LOST')) then
    qualifies:=points>=60;
  else
    qualifies:=pose_private.lead_behavior_gate(p_user,p_property,score,p_now);
  end if;
  select * into review from pose_private.lead_behavior_reviews where user_id=p_user and property_id=p_property;
  if review.status='Pending' then
    next_check:=least(next_check,review.requested_at+interval '10 minutes 1 second');
  end if;
  select u.email, p.contact_phone,
    case when ltrim(u.phone,'+')=ltrim(p.contact_phone,'+') then u.phone_confirmed_at end phone_verified_at,
    coalesce(nullif(trim(p.display_name),''),'Khách hàng TERAVA') full_name into identity
  from auth.users u join public.account_profiles p on p.user_id=u.id
  where u.id=p_user and not coalesce(u.is_anonymous,false)
    and coalesce(u.raw_app_meta_data->>'role','User')='User'
    and coalesce(u.raw_app_meta_data->>'account_status','active')='active'
    and (u.banned_until is null or u.banned_until<=p_now)
    and p.contact_phone~'^[+][1-9][0-9]{7,14}$';
  if found then
    select * into customer from public.customers where auth_user_id=p_user for update;
    if qualifies and (customer.id is null or customer.phone is distinct from identity.contact_phone
      or customer.phone_verified_at is distinct from identity.phone_verified_at) then
      perform pg_advisory_xact_lock(hashtextextended(identity.contact_phone,3));
      -- A contact number entered in a profile does not identify an existing customer.
      if exists(select 1 from public.customers c where c.id is distinct from customer.id
        and (ltrim(c.phone,'+')=ltrim(identity.contact_phone,'+')
          or (identity.contact_phone like '+84%' and c.phone='0'||substring(identity.contact_phone from 4)))) then
        next_check:=least(next_check,p_now+interval '5 minutes');
      elsif customer.id is null then
        insert into public.customers(full_name,phone,email,source,auth_user_id,phone_verified_at)
        values(identity.full_name,identity.contact_phone,identity.email,'WebChat',p_user,identity.phone_verified_at)
        returning * into customer;
      else
        update public.customers set phone=identity.contact_phone,phone_verified_at=identity.phone_verified_at
        where id=customer.id returning * into customer;
      end if;
    end if;
    if customer.id is not null and customer.phone=identity.contact_phone then
      v_lead_id:=pose_private.lead_for_property(customer.id,p_property);
      if v_lead_id is null and qualifies and exists(select 1 from public.property_public_catalog where id=p_property) then
        insert into public.leads(customer_id,property_id,source) values(customer.id,p_property,'AIBehavior')
        on conflict(customer_id,property_id) where property_id is not null do nothing returning id into v_lead_id;
        did_create:=v_lead_id is not null;
        v_lead_id:=coalesce(v_lead_id,pose_private.lead_for_property(customer.id,p_property));
      end if;
      if v_lead_id is not null then
        select * into lead from public.leads where id=v_lead_id for update;
        if qualifies and (did_create or ((lead.archived or lead.status in ('CONVERTED','LOST'))
          and (lead.behavior_score is null or lead.behavior_score<60
            or exists(select 1 from pose_private.lead_behavior_signals s where s.user_id=p_user
              and s.property_id=p_property and s.occurred_at>lead.behavior_evaluated_at)))) then
          insert into public.lead_events(lead_id,actor_kind,action,after_data)
          values(v_lead_id,'AI',case when did_create then 'lead_behavior_created' else 'lead_behavior_renewed' end,
            jsonb_build_object('property_id',p_property,'score',points,'signals',score->'signals',
              'ai',case when review.status in ('Approved','Fallback') then review.decision end));
        end if;
        update public.leads set property_id=coalesce(property_id,p_property),behavior_score=points,
          behavior_signals=score->'signals',behavior_evaluated_at=p_now,
          behavior_qualification=case when did_create then (score-'expires')||jsonb_build_object('ai',
            case when review.status in ('Approved','Fallback') then review.decision end)
            else behavior_qualification end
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
  elsif qualifies then
    next_check:=least(next_check,p_now+interval '5 minutes');
  end if;
  if next_check is null then
    delete from pose_private.lead_behavior_queue where user_id=p_user and property_id=p_property;
  else
    update pose_private.lead_behavior_queue set run_after=next_check where user_id=p_user and property_id=p_property;
  end if;
end $$;

-- The agent reads behaviour without customer identity (no name, phone or email).
create function public.pose_system_lead_reviews_claim(p_limit integer default 5) returns jsonb
language plpgsql security definer set search_path='' as $$
declare rv record; stamp timestamptz:=clock_timestamp(); items jsonb:='[]';
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  for rv in select * from pose_private.lead_behavior_reviews
    where status='Pending' and (claimed_at is null or claimed_at<stamp-interval '2 minutes')
    order by requested_at limit least(10,greatest(1,coalesce(p_limit,5))) for update skip locked loop
    update pose_private.lead_behavior_reviews set claimed_at=stamp where user_id=rv.user_id and property_id=rv.property_id;
    items:=items||jsonb_build_array(jsonb_build_object(
      'user_id',rv.user_id,'property_id',rv.property_id,'score',rv.score,'signals',rv.signals,
      'property',(select jsonb_build_object('code',p.code,'name',p.name,'property_type',p.property_type,
          'transaction_type',p.transaction_type,'location',p.location,'price',p.price,'area',p.area,'bedrooms',p.bedrooms)
        from public.property_products p where p.id=rv.property_id),
      'interactions',(select coalesce(jsonb_agg(x order by x.last_at desc),'[]') from (
        select p.code,p.name,p.property_type,p.transaction_type,p.location,p.price,p.area,p.bedrooms,
          jsonb_agg(distinct s.kind) as kinds,count(distinct s.local_day) as days,max(s.occurred_at) as last_at
        from pose_private.lead_behavior_signals s join public.property_products p on p.id=s.property_id
        where s.user_id=rv.user_id and s.occurred_at>=stamp-interval '14 days'
        group by p.id,p.code,p.name,p.property_type,p.transaction_type,p.location,p.price,p.area,p.bedrooms
        order by max(s.occurred_at) desc limit 10) x)));
  end loop;
  return jsonb_build_object('items',items);
end $$;

create function public.pose_system_lead_review_decide(p_user uuid,p_property uuid,p_create boolean,
  p_decision jsonb,p_profile jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare stamp timestamptz:=clock_timestamp();
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  if p_create is null or jsonb_typeof(p_decision) is distinct from 'object'
    or exists(select 1 from jsonb_object_keys(p_decision) k where k not in ('temperature','reason','model'))
    or coalesce(p_decision->>'temperature','') not in ('HOT','WARM','COLD')
    or char_length(btrim(coalesce(p_decision->>'reason',''))) not between 3 and 500
    or char_length(coalesce(p_decision->>'model',''))>100
    or (p_profile is not null and not pose_private.interest_profile_valid(p_profile)) then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,3));
  update pose_private.lead_behavior_reviews set status=case when p_create then 'Approved' else 'Declined' end,
    decided_at=stamp,decision=p_decision||jsonb_build_object('create',p_create)
    where user_id=p_user and property_id=p_property and status='Pending';
  if not found then return false; end if;
  if p_profile is not null and exists(select 1 from pose_private.lead_behavior_permissions where user_id=p_user) then
    insert into pose_private.customer_interest_profiles values(p_user,p_profile,'AI',stamp)
    on conflict(user_id) do update set profile=excluded.profile,source=excluded.source,updated_at=excluded.updated_at;
  end if;
  perform pose_private.lead_behavior_wake(p_user,p_property);
  return true;
end $$;

-- Turning analysis off also removes everything derived from it, marketing included.
create or replace function public.pose_lead_behavior_preference(p_enabled boolean default null) returns jsonb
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
      delete from pose_private.lead_behavior_reviews where user_id=actor;
      delete from pose_private.customer_interest_profiles where user_id=actor;
      delete from pose_private.marketing_email_permissions where user_id=actor;
      update pose_private.marketing_email_outbox set status='Cancelled' where user_id=actor and status='Pending';
    end if;
  end if;
  select exists(select 1 from pose_private.lead_behavior_permissions where user_id=actor) into enabled;
  return jsonb_build_object('enabled',enabled);
end $$;

-- ---------------------------------------------------------------------------
-- Marketing email
-- ---------------------------------------------------------------------------

create function pose_private.marketing_recipients()
returns table(user_id uuid,email text,display_name text,unsubscribe_token uuid,enabled_at timestamptz,last_digest_at timestamptz)
language sql stable set search_path='' as $$
  select m.user_id,u.email,p.display_name,m.unsubscribe_token,m.enabled_at,m.last_digest_at
  from pose_private.marketing_email_permissions m
  join pose_private.lead_behavior_permissions b on b.user_id=m.user_id
  join auth.users u on u.id=m.user_id
  left join public.account_profiles p on p.user_id=m.user_id
  where u.email is not null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
    and coalesce(u.raw_app_meta_data->>'role','User')='User'
    and coalesce(u.raw_app_meta_data->>'account_status','active')='active'
    and (u.banned_until is null or u.banned_until<=now());
$$;

create function public.pose_marketing_email_preference(p_enabled boolean default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=pose_private.require_customer(); u auth.users;
begin
  select * into u from auth.users where id=actor;
  if p_enabled is not null then
    perform pg_advisory_xact_lock(hashtextextended(actor::text,3));
    if p_enabled then
      if not exists(select 1 from pose_private.lead_behavior_permissions where user_id=actor) then
        raise exception 'BEHAVIOR_REQUIRED' using errcode='22023'; end if;
      if u.email is null or u.email_confirmed_at is null then
        raise exception 'EMAIL_REQUIRED' using errcode='22023'; end if;
      insert into pose_private.marketing_email_permissions(user_id,enabled_at) values(actor,clock_timestamp())
        on conflict do nothing;
    else
      delete from pose_private.marketing_email_permissions where user_id=actor;
      update pose_private.marketing_email_outbox set status='Cancelled' where user_id=actor and status='Pending';
    end if;
  end if;
  return jsonb_build_object(
    'enabled',exists(select 1 from pose_private.marketing_email_permissions where user_id=actor),
    'behavior_enabled',exists(select 1 from pose_private.lead_behavior_permissions where user_id=actor),
    'email',case when u.email_confirmed_at is not null then u.email end);
end $$;

create function public.pose_system_marketing_unsubscribe(p_token uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  delete from pose_private.marketing_email_permissions where unsubscribe_token=p_token returning user_id into actor;
  if actor is null then return false; end if;
  update pose_private.marketing_email_outbox set status='Cancelled' where user_id=actor and status='Pending';
  return true;
end $$;

create function pose_private.marketing_property_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.publication='Published' and new.availability='Available' then
    if tg_op='INSERT' or old.publication is distinct from 'Published' or old.availability is distinct from 'Available' then
      insert into pose_private.marketing_property_events(property_id,kind) values(new.id,'New');
    elsif old.price is not null and new.price is not null and new.price<old.price*0.99 then
      insert into pose_private.marketing_property_events(property_id,kind) values(new.id,'PriceDrop');
    end if;
  end if;
  return new;
end $$;
create trigger marketing_property_changed after insert or update of publication,availability,price
  on public.property_products for each row execute function pose_private.marketing_property_changed();

create function public.pose_system_marketing_plan(p_instant_cooldown interval default interval '72 hours',
  p_digest_interval interval default interval '7 days',p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path='' as $$
declare ev record; r record; prof jsonb; stamp timestamptz:=clock_timestamp(); box uuid; picks uuid[];
  lim integer:=least(100,greatest(1,coalesce(p_limit,20))); instant integer:=0; digest integer:=0;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  if p_instant_cooldown is null or p_digest_interval is null
    or p_instant_cooldown<interval '1 minute' or p_digest_interval<interval '1 minute' then
    raise exception 'INVALID_INPUT' using errcode='22023'; end if;

  -- Instant: a newly available or cheaper listing that fits a customer's profile.
  for ev in select e.id,e.property_id,e.kind,e.created_at,p.property_type,p.location,p.price,p.transaction_type,p.bedrooms,
      p.publication,p.availability
    from pose_private.marketing_property_events e join public.property_products p on p.id=e.property_id
    where e.processed_at is null order by e.id limit lim for update of e skip locked loop
    -- Events queued while email was switched off are too old to announce as news.
    if ev.publication='Published' and ev.availability='Available' and ev.created_at>=stamp-interval '3 days'
      and exists(select 1 from public.property_public_catalog c where c.id=ev.property_id) then
      for r in select * from pose_private.marketing_recipients() loop
        perform pg_advisory_xact_lock(hashtextextended(r.user_id::text,7));
        continue when exists(select 1 from pose_private.marketing_sent_properties s
          where s.user_id=r.user_id and s.property_id=ev.property_id);
        continue when exists(select 1 from pose_private.lead_behavior_signals s
          where s.user_id=r.user_id and s.property_id=ev.property_id);
        continue when exists(select 1 from pose_private.marketing_email_outbox o where o.user_id=r.user_id
          and o.kind='Instant' and o.status<>'Cancelled' and o.created_at>stamp-p_instant_cooldown);
        prof:=pose_private.marketing_profile(r.user_id);
        continue when pose_private.marketing_match(prof,ev.property_type,ev.location,ev.price,ev.transaction_type,ev.bedrooms) is null;
        insert into pose_private.marketing_email_outbox(user_id,kind,reason,property_ids)
          values(r.user_id,'Instant',ev.kind,array[ev.property_id]) returning id into box;
        insert into pose_private.marketing_sent_properties values(r.user_id,ev.property_id,box);
        instant:=instant+1;
      end loop;
    end if;
    update pose_private.marketing_property_events set processed_at=stamp where id=ev.id;
  end loop;

  -- Digest: up to five matching listings the customer has not seen or been sent.
  for r in select * from pose_private.marketing_recipients() x
    where coalesce(x.last_digest_at,x.enabled_at)<=stamp-p_digest_interval
    order by coalesce(x.last_digest_at,x.enabled_at) limit lim loop
    perform pg_advisory_xact_lock(hashtextextended(r.user_id::text,7));
    update pose_private.marketing_email_permissions set last_digest_at=stamp where user_id=r.user_id;
    prof:=pose_private.marketing_profile(r.user_id);
    continue when prof is null;
    select array_agg(id order by strength desc,updated_at desc) into picks from (
      select p.id,p.updated_at,pose_private.marketing_match(prof,p.property_type,p.location,p.price,p.transaction_type,p.bedrooms) strength
      from public.property_products p
      where p.publication='Published' and p.availability='Available'
        and exists(select 1 from public.property_public_catalog c where c.id=p.id)
        and not exists(select 1 from pose_private.marketing_sent_properties s where s.user_id=r.user_id and s.property_id=p.id)
        and not exists(select 1 from pose_private.lead_behavior_signals s where s.user_id=r.user_id and s.property_id=p.id)
    ) m where strength is not null;
    continue when picks is null;
    picks:=picks[1:5];
    insert into pose_private.marketing_email_outbox(user_id,kind,reason,property_ids)
      values(r.user_id,'Digest','Digest',picks) returning id into box;
    insert into pose_private.marketing_sent_properties select r.user_id,x,box from unnest(picks) x;
    digest:=digest+1;
  end loop;
  return jsonb_build_object('instant',instant,'digest',digest);
end $$;

-- Consent and availability are checked again right before sending.
create function public.pose_system_marketing_claim(p_limit integer default 10) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o record; r record; props jsonb; stamp timestamptz:=clock_timestamp(); items jsonb:='[]';
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  for o in select * from pose_private.marketing_email_outbox
    where status='Pending' or (status='Sending' and claimed_at<stamp-interval '10 minutes')
    order by created_at limit least(50,greatest(1,coalesce(p_limit,10))) for update skip locked loop
    select * into r from pose_private.marketing_recipients() x where x.user_id=o.user_id;
    if not found then
      update pose_private.marketing_email_outbox set status='Cancelled' where id=o.id; continue;
    end if;
    select jsonb_agg(jsonb_build_object('id',p.id,'code',p.code,'name',p.name,'location',p.location,'price',p.price,
        'area',p.area,'bedrooms',p.bedrooms,'property_type',p.property_type,'transaction_type',p.transaction_type)
        order by array_position(o.property_ids,p.id)) into props
      from public.property_products p where p.id=any(o.property_ids)
        and p.publication='Published' and p.availability='Available';
    if props is null then
      update pose_private.marketing_email_outbox set status='Cancelled' where id=o.id; continue;
    end if;
    update pose_private.marketing_email_outbox set status='Sending',claimed_at=stamp,attempts=attempts+1 where id=o.id;
    items:=items||jsonb_build_array(jsonb_build_object('id',o.id,'kind',o.kind,'reason',o.reason,
      'email',r.email,'name',r.display_name,'unsubscribe_token',r.unsubscribe_token,
      'summary',pose_private.marketing_profile(o.user_id)->>'summary','properties',props));
  end loop;
  return jsonb_build_object('items',items);
end $$;

create function public.pose_system_marketing_complete(p_id uuid,p_sent boolean,p_error text default null) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  update pose_private.marketing_email_outbox set
    status=case when p_sent then 'Sent' when attempts>=3 then 'Failed' else 'Pending' end,
    sent_at=case when p_sent then clock_timestamp() end,
    last_error=case when p_sent then null else left(coalesce(p_error,'SEND_FAILED'),200) end
    where id=p_id and status='Sending';
  return found;
end $$;

revoke execute on function
  pose_private.interest_profile_valid(jsonb),pose_private.customer_rule_profile(uuid),pose_private.marketing_profile(uuid),
  pose_private.marketing_match(jsonb,text,text,numeric,text,integer),
  pose_private.lead_behavior_gate(uuid,uuid,jsonb,timestamptz),pose_private.marketing_recipients(),
  pose_private.marketing_property_changed()
from public,anon,authenticated;
revoke all on function public.pose_marketing_email_preference(boolean) from public,anon,authenticated;
grant execute on function public.pose_marketing_email_preference(boolean) to authenticated;
revoke all on function public.pose_system_lead_reviews_claim(integer),
  public.pose_system_lead_review_decide(uuid,uuid,boolean,jsonb,jsonb),
  public.pose_system_marketing_unsubscribe(uuid),public.pose_system_marketing_plan(interval,interval,integer),
  public.pose_system_marketing_claim(integer),public.pose_system_marketing_complete(uuid,boolean,text)
from public,anon,authenticated;
grant execute on function public.pose_system_lead_reviews_claim(integer),
  public.pose_system_lead_review_decide(uuid,uuid,boolean,jsonb,jsonb),
  public.pose_system_marketing_unsubscribe(uuid),public.pose_system_marketing_plan(interval,interval,integer),
  public.pose_system_marketing_claim(integer),public.pose_system_marketing_complete(uuid,boolean,text)
to service_role;

commit;
