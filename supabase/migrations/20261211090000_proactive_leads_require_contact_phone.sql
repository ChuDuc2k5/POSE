begin;

-- A saved contact phone qualifies the profile. Preserve the actual phone verification state.
create or replace function pose_private.lead_behavior_evaluate(p_user uuid,p_property uuid,p_now timestamptz) returns void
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
    if points>=60 and (customer.id is null or customer.phone is distinct from identity.contact_phone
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

commit;
