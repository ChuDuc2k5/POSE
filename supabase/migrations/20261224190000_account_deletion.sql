begin;

-- Removes a customer's personal data when they delete their account. Business
-- records that staff and reports rely on (leads, appointments, inquiries) stay,
-- without anything that identifies the person. The backend calls this after
-- checking the password, then removes the sign-in itself through Supabase Auth.
-- Running it again is safe, so a failed attempt can be repeated.
create or replace function pose_private.erase_customer_account(p_user uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  hidden constant text:='Khách hàng đã xoá';
  why constant text:='Khách hàng đã xoá tài khoản';
  v_customer uuid;
  v_leads uuid[];
  v_sessions uuid[];
  v_calls uuid[];
  avatars jsonb;
  images jsonb;
  recordings jsonb;
begin
  if not exists(
    select 1 from auth.users u
    where u.id=p_user and coalesce(u.raw_app_meta_data->>'role','User')='User'
  ) then
    raise exception 'CUSTOMER_REQUIRED' using errcode='42501';
  end if;
  -- The same lock as booking and hand-off, so neither can run half way through.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,3));
  select c.id into v_customer
    from public.customers c where c.auth_user_id=p_user for update;
  select coalesce(array_agg(l.id),'{}') into v_leads
    from public.leads l where l.customer_id=v_customer;
  select coalesce(array_agg(s.id),'{}') into v_sessions
    from public.ai_chat_sessions s where s.user_id=p_user;
  select coalesce(array_agg(c.id),'{}') into v_calls
    from public.calls c where c.customer_id=v_customer;
  select coalesce(jsonb_agg(p.avatar_path),'[]') into avatars
    from public.account_profiles p where p.user_id=p_user and p.avatar_path is not null;
  select coalesce(jsonb_agg(m.attachment_path),'[]') into images
    from public.conversation_messages m join public.conversations c on c.id=m.conversation_id
    where c.customer_id=v_customer and m.attachment_path is not null;
  select coalesce(jsonb_agg(r.recording_url),'[]') into recordings
    from public.call_recordings r where r.call_id=any(v_calls) and r.recording_url is not null;

  -- Upcoming visits are cancelled first: the advisor is told by the trigger.
  perform set_config('pose.notification_actor','User',true);
  with cancelled as (
    update public.appointments a set status='CANCELLED',cancel_reason=why,
      version=a.version+1,updated_at=now()
    where a.customer_id=v_customer and a.status in ('SCHEDULED','CONFIRMED') and a.appointment_time>now()
    returning a.*
  )
  insert into public.appointment_events(appointment_id,actor_id,actor_role,action,reason,before_data,after_data)
  select c.id,p_user,'User','cancel',why,null,
    to_jsonb(c)-'payload_fingerprint'-'idempotency_key'||jsonb_build_object('starts_at',c.appointment_time)
  from cancelled c;
  update public.appointments set notes=null where customer_id=v_customer and notes is not null;
  update public.appointment_events e set
    before_data=case when e.before_data ? 'notes' then e.before_data||'{"notes":""}' else e.before_data end,
    after_data=case when e.after_data ? 'notes' then e.after_data||'{"notes":""}' else e.after_data end
  from public.appointments a where a.id=e.appointment_id and a.customer_id=v_customer;

  -- Private activity.
  delete from public.customer_property_favorites where user_id=p_user;
  delete from public.property_views where user_id=p_user or customer_id=v_customer;
  delete from pose_private.marketing_email_permissions where user_id=p_user;
  delete from pose_private.marketing_selections where user_id=p_user;
  delete from pose_private.marketing_email_outbox where user_id=p_user;
  delete from pose_private.marketing_sent_properties where user_id=p_user;
  delete from pose_private.customer_interest_profiles where user_id=p_user;
  delete from pose_private.lead_behavior_reviews where user_id=p_user;
  delete from pose_private.lead_behavior_signals where user_id=p_user;
  delete from pose_private.lead_behavior_queue where user_id=p_user;
  delete from pose_private.lead_behavior_permissions where user_id=p_user;
  delete from public.notification_devices where user_id=p_user;
  delete from public.notifications where user_id=p_user;

  -- What advisors were told also carries the name and message previews.
  delete from public.notifications n
    where (n.kind='lead' and n.data->>'id'=any(v_leads::text[]))
      or (n.kind='message' and n.data->>'id' in (
        select c.id::text from public.conversations c where c.customer_id=v_customer));

  -- Conversations with the assistant and with advisors.
  update public.ai_request_log set question_preview=null where session_id=any(v_sessions);
  update public.ai_extracted_preferences set source_session_id=null where source_session_id=any(v_sessions);
  update public.ai_extracted_preferences set evidence=null where lead_id=any(v_leads);
  delete from public.ai_pending_actions where user_id=p_user;
  delete from public.ai_action_log where session_id=any(v_sessions);
  delete from public.ai_chat_messages where session_id=any(v_sessions);
  delete from public.ai_chat_sessions where id=any(v_sessions);
  delete from public.conversations where customer_id=v_customer;

  -- Phone calls. Without consent rows the calling service may not dial again.
  update public.call_jobs j set status='Cancelled',cancel_reason='CONSENT_WITHDRAWN',updated_at=now()
    from public.campaign_customers m
    where m.id=j.membership_id and m.customer_id=v_customer and j.status in ('Pending','Claimed');
  update public.campaign_customers set phone_e164=null,snapshot='{}' where customer_id=v_customer;
  delete from public.call_transcripts where call_id=any(v_calls);
  delete from public.call_recordings where call_id=any(v_calls);
  delete from public.call_turns where call_id=any(v_calls);
  delete from public.ai_analyses where call_id=any(v_calls);
  update public.calls set phone_e164=null,recording_status='NotConsented',transcript_status='NotConsented'
    where id=any(v_calls);
  delete from public.contact_consents c where (c.customer_id=v_customer or c.recorded_by=p_user)
    and not exists(select 1 from public.contact_suppressions s where s.lift_consent_id=c.id);

  -- Requests and leads stay for the statistics, without the person.
  update public.property_inquiries set name=hidden,phone='+99900000000',email='',message='',
    preferred_time='',request_payload='{}'
    where user_id=p_user or customer_id=v_customer;
  update public.lead_tasks set summary=why,
    status=case when status='Open' then 'Cancelled' else status end,updated_at=now()
    where customer_id=v_customer or lead_id=any(v_leads);
  insert into public.lead_events(lead_id,actor_id,actor_kind,action,reason)
    select l.id,p_user,'User','customer_deleted',why
    from public.leads l where l.id=any(v_leads) and not l.archived;
  update public.leads set archived=true,notes=null,needs='{}',behavior_signals=null,
    version=version+1,updated_at=now()
    where id=any(v_leads);
  update public.customers set full_name=hidden,phone='xoa-'||left(replace(id::text,'-',''),16),
    email=null,gender=null,date_of_birth=null,address=null,notes=null,
    auth_user_id=null,phone_verified_at=null,updated_at=now()
    where id=v_customer;

  insert into public.account_profiles as p(user_id,display_name) values(p_user,'Tài khoản đã xoá')
  on conflict(user_id) do update set display_name=excluded.display_name,contact_phone='',
    avatar_path=null,notifications_enabled=false,version=p.version+1,updated_at=now();
  insert into public.account_history(user_id,action) values(p_user,'account_deleted');
  return jsonb_build_object('avatars',avatars,'images',images,'recordings',recordings);
end $$;

create or replace function public.pose_system_erase_customer_account(p_user uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SYSTEM_REQUIRED' using errcode='42501';
  end if;
  return pose_private.erase_customer_account(p_user);
end $$;

revoke all on function pose_private.erase_customer_account(uuid),
  public.pose_system_erase_customer_account(uuid) from public,anon,authenticated;
grant execute on function public.pose_system_erase_customer_account(uuid) to service_role;

commit;
