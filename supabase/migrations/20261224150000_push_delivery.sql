begin;

create or replace function pose_private.notification_marketing_match() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  first_name text:='Bất động sản';
  first_location text;
  notification_body text;
  listing_count integer:=coalesce(array_length(new.property_ids,1),0);
begin
  begin
    select coalesce(p.name,'Bất động sản'),p.location into first_name,first_location
      from public.property_products p where p.id=new.property_ids[1];
    if listing_count=1 then
      notification_body:=first_name||case when nullif(btrim(first_location),'') is not null
        then ' · '||btrim(first_location) else '' end;
    else
      notification_body:=first_name||' và '||(listing_count-1)||' căn khác phù hợp với bạn.';
    end if;
    perform pose_private.create_notification(
      new.user_id,'property','Có căn phù hợp với bạn',notification_body,
      jsonb_build_object('screen','property','id',new.property_ids[1]),
      'property-match:'||new.id
    );
  exception when others then
    raise warning 'notification skipped: %',sqlerrm;
  end;
  return new;
end $$;
revoke all on function pose_private.notification_marketing_match() from public,anon,authenticated;
drop trigger if exists mobile_notification_marketing_match on pose_private.marketing_email_outbox;
create trigger mobile_notification_marketing_match after insert on pose_private.marketing_email_outbox
for each row execute function pose_private.notification_marketing_match();

create or replace function public.pose_system_notification_claim(p_limit integer default 50) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  n record;
  items jsonb:='[]'::jsonb;
  stamp timestamptz:=clock_timestamp();
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SYSTEM_REQUIRED' using errcode='42501';
  end if;
  update public.notifications set push_status='Failed',push_error='DELIVERY_UNKNOWN'
    where push_status='Sending' and claimed_at<stamp-interval '10 minutes';
  for n in select x.* from public.notifications x
    where x.push_status='Pending' order by x.created_at,x.id
    limit least(100,greatest(1,coalesce(p_limit,50))) for update skip locked loop
    update public.notifications set push_status='Sending',push_attempts=push_attempts+1,claimed_at=stamp
      where id=n.id;
    items:=items||jsonb_build_array(jsonb_build_object(
      'id',n.id,
      'user_id',n.user_id,
      'kind',n.kind,
      'title',n.title,
      'body',n.body,
      'data',n.data,
      'created_at',n.created_at,
      'image_id',case
        when n.kind='property' and n.data->>'id' ~
          '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        then (select m.id from public.property_media m
          where m.property_id=(n.data->>'id')::uuid
            and m.media_type='Image' and m.visibility='Public' and m.visible and not m.removed
          order by m.sort_order,m.id limit 1)
        else null
      end,
      'devices',case when coalesce((select p.notifications_enabled from public.account_profiles p
          where p.user_id=n.user_id),true) then
        coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'token',d.token,'platform',d.platform))
          from public.notification_devices d where d.user_id=n.user_id),'[]'::jsonb)
        else '[]'::jsonb end
    ));
  end loop;
  return jsonb_build_object('items',items);
end $$;

commit;
