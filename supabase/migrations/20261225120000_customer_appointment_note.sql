-- A customer reads back the note they wrote when booking, never what staff wrote.
-- Apply after 20261225090000_security_hardening.sql. Changes functions only.
begin;

create or replace function pose_private.customer_appointment_note(p_appointment public.appointments)
returns text language sql stable security definer set search_path='' as $$
  select case
    when p_appointment.source is distinct from 'AI' then null
    when exists(
      select 1 from public.appointment_events e
      where e.appointment_id=p_appointment.id and e.actor_role<>'User' and e.before_data is not null
        and coalesce(e.before_data->>'notes','')<>coalesce(e.after_data->>'notes','')
    ) then null
    -- The booking adds this line for the advisor when the number is not verified.
    else nullif(btrim(regexp_replace(p_appointment.notes,'^SĐT chưa xác minh: [^\n]*(\n|$)','')),'')
  end;
$$;
revoke all on function pose_private.customer_appointment_note(public.appointments)
  from public,anon,authenticated;

create or replace function public.pose_customer_appointment_detail(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=pose_private.require_customer(); result jsonb;
begin
  select jsonb_build_object(
    'id',a.id,'starts_at',a.appointment_time,'ends_at',a.ends_at,
    'status',a.status,'notes',pose_private.customer_appointment_note(a),'cancel_reason',a.cancel_reason,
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
revoke all on function public.pose_customer_appointment_detail(uuid) from public,anon;
grant execute on function public.pose_customer_appointment_detail(uuid) to authenticated;
notify pgrst,'reload schema';

commit;
