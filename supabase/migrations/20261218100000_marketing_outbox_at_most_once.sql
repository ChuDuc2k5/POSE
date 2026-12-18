begin;

-- Delivery may have succeeded even when the worker could not record completion.
-- Never reclaim such an item: its final delivery state is unknown.
create or replace function public.pose_system_marketing_claim(p_limit integer default 10) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o record; r record; props jsonb; stamp timestamptz:=clock_timestamp(); items jsonb:='[]';
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;

  update pose_private.marketing_email_outbox
    set status='Failed', last_error='DELIVERY_UNKNOWN'
    where status='Sending' and claimed_at<stamp-interval '10 minutes';

  for o in select * from pose_private.marketing_email_outbox
    where status='Pending'
    order by created_at limit least(50,greatest(1,coalesce(p_limit,10))) for update skip locked loop
    select * into r from pose_private.marketing_recipients() x where x.user_id=o.user_id;
    if not found then
      update pose_private.marketing_email_outbox set status='Cancelled' where id=o.id; continue;
    end if;
    select jsonb_agg(jsonb_build_object('id',p.id,'code',p.code,'name',p.name,'location',p.location,'price',p.price,
        'area',p.area,'bedrooms',p.bedrooms,'property_type',p.property_type,'transaction_type',p.transaction_type,
        'pick_reason',o.pick_reasons->>p.id::text)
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

revoke all on function public.pose_system_marketing_claim(integer) from public,anon,authenticated;
grant execute on function public.pose_system_marketing_claim(integer) to service_role;

commit;
