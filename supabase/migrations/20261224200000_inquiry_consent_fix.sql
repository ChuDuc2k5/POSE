begin;

-- A customer with a verified phone who allowed calls could not send an inquiry:
-- the variables "evidence" and "purpose" had the same names as columns, so the
-- insert below failed with "column reference is ambiguous". Only names change.
create or replace function pose_private.inquiry_consent_bridge() returns trigger
language plpgsql security definer set search_path='' as $$
declare x record; v_purpose text;
begin
  if new.customer_id is null or not new.phone_verified then return new; end if;
  for x in select * from jsonb_each(coalesce(new.consent,'{}'::jsonb)) loop
    v_purpose:=case x.key when 'call' then 'Call' when 'ai' then 'AIVoice'
      when 'transcript' then 'Transcript' when 'recording' then 'Recording' end;
    if v_purpose is not null and x.value='true'::jsonb then
      insert into public.contact_consents(phone_e164,customer_id,lead_id,purpose,status,channel,source,evidence,policy_version,source_ref)
      select new.phone,new.customer_id,new.lead_id,v_purpose,'Granted','Web','Inquiry form',new.id::text||': '||coalesce(q.item->>'status',x.key),coalesce(q.item->>'version','CONTACT_POLICY_VERSION'),new.id::text
      from (select coalesce((select z from jsonb_array_elements(coalesce(new.consent_evidence,'[]'::jsonb)) z where z->>'purpose'=x.key limit 1),'{}'::jsonb) item) q
      on conflict (source_ref,purpose) where source_ref is not null do nothing;
    end if;
  end loop;
  return new;
end $$;

commit;
