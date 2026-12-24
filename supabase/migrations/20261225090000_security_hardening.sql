-- Security hardening found in the review of 25 December 2026. Apply after
-- 20261224210000_customer_feedback.sql. Changes functions, policies and grants
-- only: no table, column or row is removed.
begin;

-- 1. Chat and notifications check that the account is active and the session valid.
create or replace function pose_private.conversation_role() returns text
language plpgsql stable security definer set search_path='' as $$
begin
  -- Raises for a suspended account or a revoked session.
  perform pose_private.require_account();
  return pose_private.pose_access_context()->>'role';
end $$;

drop policy if exists notifications_owner on public.notifications;
create policy notifications_owner on public.notifications for select to authenticated
  using (user_id=(select pose_private.require_account()));
drop policy if exists notification_devices_owner on public.notification_devices;
create policy notification_devices_owner on public.notification_devices for select to authenticated
  using (user_id=(select pose_private.require_account()));

create or replace function pose_private.mobile_notifications(p_kind text,p_cursor text,p_limit integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=pose_private.require_account();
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
  if p_kind is not null and p_kind not in ('appointment','lead','inquiry','property','system','message') then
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
declare uid uuid:=pose_private.require_account(); n integer;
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
  perform pose_private.require_account();
  if (select pose_private.pose_access_context()->>'role') not in ('User','Sales') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  update public.notifications set deleted_at=now() where id=p_id and user_id=auth.uid() and deleted_at is null;
  return jsonb_build_object('deleted',true);
end $$;

create or replace function pose_private.mobile_notification_device(p_token text,p_platform text,p_remove boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform pose_private.require_account();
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

-- 2. A photo path must be exactly the one the backend creates.
create or replace function public.pose_mobile_conversation_image(
  p_conversation uuid,
  p_message_id uuid,
  p_client_id uuid,
  p_path text
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare role text:=pose_private.conversation_role(); c public.conversations; m public.conversation_messages;
begin
  if role not in ('User', 'Sales')
    or not pose_private.conversation_allowed(p_conversation)
    or p_path is null
    or p_path !~ ('^' || p_conversation::text || '/[0-9a-f-]{36}\.(jpeg|png|webp)$') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select * into c from public.conversations where id=p_conversation;
  insert into public.conversation_messages(conversation_id,sender_auth_id,sender_role,kind,attachment_path,client_id)
    values(p_conversation, auth.uid(), role, 'image', p_path, p_client_id)
    on conflict (conversation_id, client_id) do update
      set client_id = excluded.client_id
    returning * into m;
  update public.conversations
  set last_message_at = m.created_at,
      last_message_preview = 'Đã gửi một hình ảnh'
  where id = p_conversation;
  return jsonb_build_object(
    'id', m.id, 'conversationId', m.conversation_id, 'kind', 'image',
    'attachmentPath', m.attachment_path,
    'createdAt', m.created_at, 'mine', true,
    'senderAuthId', m.sender_auth_id,
    'senderRole', m.sender_role,
    'customerAuthId', (select auth_user_id from public.customers where id = c.customer_id),
    'salesAuthId', (select auth_user_id from public.users where id = c.sales_id)
  );
end $$;

-- 3. An advisor sees a conversation only while the customer is assigned to them.
create or replace function public.pose_mobile_conversations(p_cursor text default null, p_limit integer default 20)
returns jsonb language plpgsql security definer set search_path='' as $$
  declare
    uid uuid := auth.uid();
    role text := pose_private.conversation_role();
    stamp timestamptz;
    cid uuid;
    items jsonb;
    next_cursor text;
begin
  if role not in ('User','Sales') or p_limit not between 1 and 50 then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_cursor is not null then
    begin
      stamp := split_part(p_cursor, '|', 1)::timestamptz;
      cid := split_part(p_cursor, '|', 2)::uuid;
    exception when others then
      raise exception 'INVALID_INPUT' using errcode = '22023';
    end;
  end if;
  select coalesce(
    jsonb_agg(
      pose_private.conversation_item(x.id)
      order by x.last_message_at desc nulls last, x.id desc
    ),
    '[]'::jsonb
  )
    into items
    from (
      select c.* from public.conversations c
      where (
        role = 'User' and c.customer_id = pose_private.conversation_customer()
        or role = 'Sales' and c.sales_id = pose_private.conversation_sales()
          and pose_private.conversation_allowed(c.id)
      )
      and (p_cursor is null or (c.last_message_at, c.id) < (stamp, cid))
      order by c.last_message_at desc nulls last, c.id desc
      limit p_limit
    ) x;
  select x.last_message_at, x.id into stamp, cid
  from (
    select c.last_message_at, c.id from public.conversations c
    where (
      role = 'User' and c.customer_id = pose_private.conversation_customer()
      or role = 'Sales' and c.sales_id = pose_private.conversation_sales()
          and pose_private.conversation_allowed(c.id)
    )
    and (p_cursor is null or (c.last_message_at, c.id) < (stamp, cid))
    order by c.last_message_at desc nulls last, c.id desc
    limit p_limit
  ) x
  order by x.last_message_at asc nulls first, x.id asc
  limit 1;
  if cid is not null and (select count(*) from jsonb_array_elements(items)) = p_limit then
    next_cursor := stamp::text || '|' || cid::text;
  end if;
  return jsonb_build_object('items',items,'nextCursor',next_cursor);
end $$;

create or replace function public.pose_mobile_conversations_unread_count() returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object('total',coalesce(sum((pose_private.conversation_item(c.id)->>'unreadCount')::integer),0))
  from public.conversations c
  where (pose_private.conversation_role()='User' and c.customer_id=pose_private.conversation_customer())
    or (pose_private.conversation_role()='Sales' and c.sales_id=pose_private.conversation_sales()
      and pose_private.conversation_allowed(c.id));
$$;

-- A customer without a booking or request yet gets a reason, not a permission error.
create or replace function public.pose_mobile_conversation_create(
  p_property_id uuid default null,
  p_lead_id uuid default null
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  role text := pose_private.conversation_role();
  customer uuid := pose_private.conversation_customer();
  sales uuid;
  lead uuid;
  result uuid;
begin
  if role not in ('User','Sales') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if role='Sales' then
    select a.sales_id, a.lead_id into sales, lead
    from public.lead_assignments a join public.leads l on l.id = a.lead_id
    where a.lead_id = p_lead_id
      and a.sales_id = pose_private.conversation_sales()
      and a.is_active
    limit 1;
    if sales is null then raise exception 'FORBIDDEN' using errcode='42501'; end if;
    select c.id into customer
    from public.leads l join public.customers c on c.id = l.customer_id
    where l.id = lead;
  else
    if customer is null then raise exception 'CUSTOMER_REQUIRED' using errcode='P0003'; end if;
    select a.sales_id, a.lead_id into sales, lead
    from public.lead_assignments a join public.leads l on l.id = a.lead_id
    where l.customer_id = customer
      and a.is_active
      and (p_property_id is null or l.property_id = p_property_id)
    order by a.assigned_at desc
    limit 1;
    if sales is null and p_property_id is not null then
      select a.sales_id,a.lead_id into sales,lead from public.lead_assignments a join public.leads l on l.id=a.lead_id
        where l.customer_id=customer and a.is_active order by a.assigned_at desc limit 1;
    end if;
    if sales is null then
      insert into public.leads(customer_id, property_id, source)
        values (customer, p_property_id, 'WebChat')
        returning id into lead;
      begin
        perform pose_private.lead_route(lead);
      exception when others then
        raise warning 'mobile lead routing failed: %', sqlerrm;
        raise exception 'NO_SALES' using errcode = 'P0003';
      end;
      select a.sales_id into sales from public.lead_assignments a where a.lead_id=lead and a.is_active limit 1;
    end if;
    if sales is null then
      raise exception 'NO_SALES' using errcode = 'P0003';
    end if;
  end if;
  insert into public.conversations(customer_id,sales_id,lead_id,property_id)
    values(customer,sales,lead,p_property_id)
    on conflict (customer_id, sales_id) do update
      set property_id = coalesce(conversations.property_id, excluded.property_id),
          lead_id = coalesce(conversations.lead_id, excluded.lead_id)
    returning id into result;
  return pose_private.conversation_item(result);
end $$;

-- 4. Property search cannot be blocked by filling the snapshot table.
create or replace function pose_private.search_properties(p_filters jsonb,p_page integer,p_size integer,p_snapshot uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare snap pose_private.property_search_snapshots; rows jsonb; fresh text; n integer; key text; value numeric; reusable uuid;
begin
  if p_filters is null or jsonb_typeof(p_filters)<>'object' or p_page is null or p_page not between 1 and 10000
     or p_size is null or p_size not between 1 and 50 or exists(select 1 from jsonb_object_keys(p_filters) k
       where not k=any(array['q','location','project','type','transaction','minPrice','maxPrice','minArea','maxArea','bedrooms','availability','sort']))
     or coalesce(p_filters->>'sort','newest') not in ('newest','priceAsc','priceDesc','areaAsc','areaDesc')
     or char_length(coalesce(p_filters->>'q',''))>120 or char_length(coalesce(p_filters->>'location',''))>120
     or (p_filters ? 'type' and p_filters->>'type' not in ('Apartment','House','Land','Villa','Office','Shop'))
     or (p_filters ? 'transaction' and p_filters->>'transaction' not in ('Sale','Rent'))
     or (p_filters ? 'availability' and p_filters->>'availability' not in ('Available','Reserved','Sold','Unavailable'))
     or (p_filters ? 'bedrooms' and (p_filters->>'bedrooms')::integer not between 0 and 100)
     or (p_filters ? 'minPrice' and (p_filters->>'minPrice')::numeric < 0)
     or (p_filters ? 'maxPrice' and (p_filters->>'maxPrice')::numeric > 1000000000000000)
     or (p_filters ? 'minArea' and (p_filters->>'minArea')::numeric < 0)
     or (p_filters ? 'maxArea' and (p_filters->>'maxArea')::numeric > 1000000000)
     or (p_filters->>'minPrice')::numeric > (p_filters->>'maxPrice')::numeric
     or (p_filters->>'minArea')::numeric > (p_filters->>'maxArea')::numeric then
    raise exception 'INVALID_FILTER' using errcode='22023';
  end if;
  foreach key in array array['q','location','project','type','availability','sort','transaction'] loop
    if p_filters ? key and jsonb_typeof(p_filters->key) is distinct from 'string' then raise exception 'INVALID_FILTER' using errcode='22023'; end if;
  end loop;
  foreach key in array array['minPrice','maxPrice','minArea','maxArea','bedrooms'] loop
    if p_filters ? key then
      if jsonb_typeof(p_filters->key) is distinct from 'number' then raise exception 'INVALID_FILTER' using errcode='22023'; end if;
      value:=(p_filters->>key)::numeric;
      if value<0 or value>(case when key like '%Price' then 1000000000000000 when key='bedrooms' then 100 else 1000000000 end)
        or (key='bedrooms' and value<>trunc(value)) then raise exception 'INVALID_FILTER' using errcode='22023'; end if;
    end if;
  end loop;
  if p_snapshot is null then
    -- Literal substring matching: punctuation cannot inject a PostgREST expression.
    select coalesce(array_agg(x.id),'{}'::uuid[]),coalesce(md5(string_agg(x.id::text||':'||x.revision,',')),'')
      into snap.ids,snap.fingerprint from (
      select p.id,p.revision from public.property_public_catalog p
      where (not p_filters ? 'q' or strpos(lower(p.code||' '||p.name||' '||p.project_name||' '||p.location),lower(p_filters->>'q'))>0)
        and (not p_filters ? 'location' or strpos(lower(p.location),lower(p_filters->>'location'))>0)
        and (not p_filters ? 'project' or p.project_id=(p_filters->>'project')::uuid)
        and (not p_filters ? 'transaction' or p.transaction_type=p_filters->>'transaction')
        and (not p_filters ? 'type' or p.property_type=p_filters->>'type')
        and (not p_filters ? 'availability' or p.availability=p_filters->>'availability')
        and (not p_filters ? 'minPrice' or p.price >= (p_filters->>'minPrice')::numeric)
        and (not p_filters ? 'maxPrice' or p.price <= (p_filters->>'maxPrice')::numeric)
        and (not p_filters ? 'minArea' or p.area >= (p_filters->>'minArea')::numeric)
        and (not p_filters ? 'maxArea' or p.area <= (p_filters->>'maxArea')::numeric)
        and (not p_filters ? 'bedrooms' or p.bedrooms>=(p_filters->>'bedrooms')::integer)
      order by case when coalesce(p_filters->>'sort','newest')='newest' then p.updated_at end desc nulls last,
        case when p_filters->>'sort'='priceAsc' then p.price end asc nulls last,
        case when p_filters->>'sort'='priceDesc' then p.price end desc nulls last,
        case when p_filters->>'sort'='areaAsc' then p.area end asc nulls last,
        case when p_filters->>'sort'='areaDesc' then p.area end desc nulls last,p.id
      limit 10001
    ) x;
    if cardinality(snap.ids)>10000 then raise exception 'FILTER_TOO_BROAD' using errcode='22023'; end if;
    perform pg_advisory_xact_lock(730003);
    delete from pose_private.property_search_snapshots where expires_at<=now();
    select id into reusable from pose_private.property_search_snapshots where filters=p_filters and fingerprint=snap.fingerprint order by expires_at desc limit 1;
    if reusable is not null then select * into snap from pose_private.property_search_snapshots where id=reusable;
    else
      -- Make room by dropping the oldest searches, so nobody can block the search for others.
      delete from pose_private.property_search_snapshots where id in (
        select id from pose_private.property_search_snapshots order by expires_at desc,id offset 999
      );
      insert into pose_private.property_search_snapshots(filters,ids,fingerprint)
      values(p_filters,snap.ids,snap.fingerprint) returning * into snap;
    end if;
  else
    select * into snap from pose_private.property_search_snapshots where id=p_snapshot and expires_at>now() and filters=p_filters;
    if not found then raise exception 'SEARCH_EXPIRED' using errcode='40001'; end if;
    select coalesce(md5(string_agg(p.id::text||':'||p.revision,',' order by u.ord)),'') into fresh
    from unnest(snap.ids) with ordinality u(id,ord) join public.property_public_catalog p on p.id=u.id;
    if fresh<>snap.fingerprint then raise exception 'SEARCH_CHANGED' using errcode='40001'; end if;
  end if;
  n:=cardinality(snap.ids);
  select coalesce(jsonb_agg(to_jsonb(p)-'revision' order by u.ord),'[]'::jsonb) into rows
  from unnest(snap.ids) with ordinality u(id,ord) join public.property_public_catalog p on p.id=u.id
  where u.ord between (p_page-1)*p_size+1 and p_page*p_size;
  return jsonb_build_object('items',rows,'total',n,'page',p_page,'pageSize',p_size,'snapshot',snap.id,'expiresAt',snap.expires_at);
end $$;

-- 5. The assistant can create a confirmation card, only in the customer's own chat.
create or replace function pose_private.ai_pending_create(p_session uuid,p_tool text,p_args jsonb,p_summary text,p_key text) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=pose_private.require_account(); a public.ai_pending_actions;
begin
 if auth.uid() is null or coalesce(auth.role(),'')<>'authenticated' then raise exception 'GUEST_NOT_ALLOWED' using errcode='42501'; end if;
 if p_tool not in ('save_favorite','request_handoff','propose_appointment') or p_args is null or p_key is null or char_length(p_key)<8 then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 select * into a from public.ai_pending_actions where idempotency_key=p_key and user_id=actor for update;
 if found then
   if a.session_id<>p_session or a.tool<>p_tool or a.args<>p_args then raise exception 'IDEMPOTENCY_CONFLICT' using errcode='23505'; end if;
   return to_jsonb(a);
 end if;
 if not exists(select 1 from public.ai_chat_sessions s where s.id=p_session and s.user_id=actor) then
   raise exception 'SESSION_FORBIDDEN' using errcode='42501';
 end if;
 insert into public.ai_pending_actions(session_id,user_id,tool,args,summary_vi,idempotency_key) values(p_session,actor,p_tool,p_args,btrim(p_summary),p_key) returning * into a;
 return to_jsonb(a);
end $$;

create or replace function public.pose_ai_create_pending(
  p_session uuid,p_tool text,p_args jsonb,p_summary text,p_key text
) returns jsonb language sql security definer set search_path='' as $$
  select pose_private.ai_pending_create(p_session,p_tool,p_args,p_summary,p_key);
$$;
revoke all on function public.pose_ai_create_pending(uuid,text,jsonb,text,text) from public,anon;
grant execute on function public.pose_ai_create_pending(uuid,text,jsonb,text,text) to authenticated;

-- 6. Deleting an account also clears the phone number kept in the lead history.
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
  update public.lead_events set after_data=after_data-'phone_e164'-'evidence'
    where lead_id=any(v_leads) and action='consent_recorded' and after_data is not null;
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

-- 7. Internal helpers are not callable on their own.
revoke all on function pose_private.conversation_role(),
  pose_private.conversation_customer(),
  pose_private.conversation_sales(),
  pose_private.conversation_allowed(uuid),
  pose_private.conversation_item(uuid),
  pose_private.notification_reminders(timestamptz)
  from public,anon,authenticated;
revoke all on function pose_private.mobile_notifications(text,text,integer),
  pose_private.mobile_notification_read(uuid,boolean),
  pose_private.mobile_notification_delete(uuid),
  pose_private.mobile_notification_device(text,text,boolean)
  from public,anon;
grant execute on function pose_private.mobile_notifications(text,text,integer),
  pose_private.mobile_notification_read(uuid,boolean),
  pose_private.mobile_notification_delete(uuid),
  pose_private.mobile_notification_device(text,text,boolean)
  to authenticated;
notify pgrst,'reload schema';

commit;
