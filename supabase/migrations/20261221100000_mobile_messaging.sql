begin;

-- Messaging is deliberately RPC-only.  The tables are private implementation
-- details; clients receive only the projections returned below.
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  sales_id uuid not null references public.users(id) on delete restrict,
  lead_id uuid references public.leads(id) on delete set null,
  property_id uuid references public.property_products(id) on delete set null,
  last_message_at timestamptz,
  last_message_preview text,
  customer_last_read_at timestamptz,
  sales_last_read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (customer_id, sales_id)
);

create table if not exists public.conversation_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_auth_id uuid not null references auth.users(id) on delete restrict,
  sender_role text not null check (sender_role in ('User', 'Sales')),
  kind text not null check (kind in ('text', 'image', 'property', 'appointment')),
  body text check (body is null or char_length(body) <= 2000),
  property_id uuid references public.property_products(id) on delete restrict,
  appointment_id uuid references public.appointments(id) on delete restrict,
  attachment_path text,
  client_id uuid not null,
  created_at timestamptz not null default now(),
  unique (conversation_id, client_id),
  check (kind <> 'text' or (body is not null and char_length(btrim(body)) > 0)),
  check (kind <> 'property' or property_id is not null),
  check (kind <> 'appointment' or appointment_id is not null),
  check (kind <> 'image' or attachment_path is not null)
);
create index if not exists conversation_messages_cursor_idx
  on public.conversation_messages (conversation_id, created_at desc, id desc);
create index if not exists conversations_customer_idx
  on public.conversations (customer_id, last_message_at desc, id desc);
create index if not exists conversations_sales_idx on public.conversations (sales_id, last_message_at desc, id desc);

alter table public.users add column if not exists accepting_leads boolean not null default true;
alter table public.users add column if not exists leads_paused_until timestamptz;
alter table public.users add column if not exists leads_paused_reason text;
do $$ begin
  alter table public.users drop constraint if exists users_leads_paused_reason_check;
  alter table public.users add constraint users_leads_paused_reason_check
    check (leads_paused_reason is null or char_length(leads_paused_reason) <= 200);
exception when undefined_table then null;
end $$;

revoke all on function pose_private.lead_route(uuid), pose_private.lead_route_batch(integer)
  from public, anon, authenticated;

-- AI booking's automatic options must use the same availability predicate.
create or replace function pose_private.ai_appointment_options(
  p_property uuid,
  p_start timestamptz default null
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  p record;
  v_area text;
  result jsonb;
begin
  select id, code, name, location into p
  from public.property_products
  where id = p_property
    and publication = 'Published'
    and availability = 'Available';
  if not found then
    raise exception 'PROPERTY_NOT_FOUND' using errcode = 'P0002';
  end if;
  v_area := nullif(btrim(split_part(p.location, ',', 1)), '');
  select jsonb_build_object(
    'property', jsonb_build_object(
      'id', p.id, 'code', p.code, 'name', p.name, 'location', p.location
    ),
    'sales', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', x.id,
          'full_name', x.full_name,
          'reason', x.reason,
          'recommended', x.rn = 1
        ) order by x.rn
      ),
      '[]'::jsonb
    )
  ) into result
  from (
    select
      u.id,
      u.full_name,
      case
        when a.owner then 'Phụ trách căn này'
        when a.area_count > 0 then 'Đã tư vấn ' || a.area_count || ' căn ở ' || v_area
        else 'Lịch trống nhiều nhất tuần này'
      end as reason,
      row_number() over (
        order by a.owner desc, (a.area_count > 0) desc,
          a.area_count desc, a.upcoming_count asc, u.full_name, u.id
      ) as rn
    from public.users u
    cross join lateral (
      select
        exists (
          select 1 from public.property_sales_owners o
          where o.property_id = p.id and o.sales_id = u.id
        ) as owner,
        (
          select count(distinct ap.property_id)
          from public.appointments ap
          join public.property_products prior on prior.id = ap.property_id
          where ap.sales_id = u.id
            and v_area is not null
            and prior.location ilike '%' || v_area || '%'
        )::integer as area_count,
        (
          select count(*)
          from public.appointments upcoming
          where upcoming.sales_id = u.id
            and upcoming.status in ('SCHEDULED', 'CONFIRMED')
            and upcoming.appointment_time >= now()
            and upcoming.appointment_time < now() + interval '7 days'
        )::integer as upcoming_count
    ) a
    where u.role = 'Sales'
      and u.account_status = 'active'
      and u.auth_user_id is not null
      and pose_private.sales_accepts_leads(u.id)
      and (
        p_start is null or not exists (
          select 1 from public.appointments busy
          where busy.sales_id = u.id
            and busy.status in ('SCHEDULED', 'CONFIRMED')
            and busy.appointment_time < p_start + interval '60 minutes'
            and coalesce(
              busy.ends_at,
              busy.appointment_time + interval '60 minutes'
            ) > p_start
        )
      )
  ) x;
  return result;
end $$;

revoke all on function pose_private.ai_appointment_options(uuid, timestamptz)
  from public, anon;
grant execute on function pose_private.ai_appointment_options(uuid, timestamptz)
  to authenticated;
do $$
begin
  if to_regprocedure('public.pose_ai_appointment_options(uuid,timestamptz)') is not null then
    grant execute on function public.pose_ai_appointment_options(uuid, timestamptz) to authenticated;
  end if;
end $$;

-- Admin suggestions are an automatic recommendation, so paused Sales are not
-- offered there. Explicit Admin assignment remains governed by Lead Management.
create or replace function pose_private.admin_sales_suggestion_facts(
  p_lead uuid,
  p_property uuid default null
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := pose_private.m11_require_admin();
  property_location text;
  history_location text;
  preference_location text;
  keeper uuid;
  current_owner uuid;
begin
  if not exists (select 1 from public.leads where id = p_lead) then
    raise exception 'SALES_SUGGESTION_INVALID' using errcode = '22023';
  end if;
  select p.location into property_location
  from public.property_products p where p.id = p_property;
  select h.location into history_location
  from (
    select p.location, a.appointment_time as occurred_at
    from public.appointments a
    join public.property_products p on p.id = a.property_id
    where a.lead_id = p_lead and a.property_id is not null
    union all
    select p.location, i.created_at as occurred_at
    from public.property_inquiries i
    join public.property_products p on p.id = i.property_id
    where i.lead_id = p_lead and i.property_id is not null
  ) h
  order by h.occurred_at desc nulls last
  limit 1;
  select l.preferred_location into preference_location
  from public.leads l where l.id = p_lead;
  select o.sales_id into keeper
  from public.property_sales_owners o where o.property_id = p_property;
  select a.sales_id into current_owner
  from public.lead_assignments a
  where a.lead_id = p_lead and a.is_active;
  return jsonb_build_object(
    'property_location', property_location,
    'history_location', history_location,
    'preference_location', preference_location,
    'property_keeper_id', keeper,
    'current_owner_id', current_owner,
    'candidates', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'sales_id', u.id,
            'name', u.full_name,
            'accepting_leads', pose_private.sales_accepts_leads(u.id),
            'territories', coalesce(
              (
                select jsonb_agg(
                  jsonb_build_object('district', t.district, 'is_backup', t.is_backup)
                  order by t.is_backup, t.district
                )
                from public.sales_territories t
                where t.sales_id = u.id
              ),
              '[]'::jsonb
            ),
            'upcoming_appointments', (
              select count(*) from public.appointments a
              where a.sales_id = u.id
                and a.status in ('SCHEDULED', 'CONFIRMED')
                and a.appointment_time >= now()
                and a.appointment_time < now() + interval '14 days'
            ),
            'open_leads', (
              select count(*)
              from public.lead_assignments a
              join public.leads l on l.id = a.lead_id
              where a.sales_id = u.id
                and a.is_active
                and not l.archived
                and l.status not in ('CONVERTED', 'LOST')
            ),
            'is_current_owner', u.id = current_owner
          ) order by u.full_name, u.id
        )
        from public.users u
        where u.role = 'Sales'
          and pose_private.lead_sales_valid(u.id)
      ),
      '[]'::jsonb
    )
  );
end $$;
revoke all on function pose_private.admin_sales_suggestion_facts(uuid, uuid)
  from public, anon, authenticated;
do $$
begin
  if to_regprocedure('public.pose_admin_sales_suggestion_facts(uuid,uuid)') is not null then
    revoke all on function public.pose_admin_sales_suggestion_facts(uuid, uuid) from public, anon, authenticated;
    grant execute on function public.pose_admin_sales_suggestion_facts(uuid, uuid) to authenticated;
  end if;
end $$;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('appointment', 'lead', 'inquiry', 'property', 'system', 'message'));

create or replace function pose_private.create_notification(
  p_user uuid, p_kind text, p_title text, p_body text, p_data jsonb, p_key text
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
  if p_user is null
    or p_kind not in ('appointment','lead','inquiry','property','system','message')
    or p_key is null then
    return null;
  end if;
  insert into public.notifications(user_id,kind,title,body,data,dedupe_key)
    values(p_user, p_kind, left(p_title,200), left(p_body,2000), coalesce(p_data,'{}'::jsonb), p_key)
    on conflict (dedupe_key) do nothing returning id into v_id;
  return v_id;
end $$;
revoke all on function pose_private.create_notification(uuid,text,text,text,jsonb,text) from public,anon,authenticated;

alter table public.conversations enable row level security;
alter table public.conversation_messages enable row level security;
revoke all on public.conversations, public.conversation_messages from public, anon, authenticated;

create or replace function pose_private.sales_accepts_leads(p_sales uuid, p_now timestamptz default now())
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.users u
    where u.id = p_sales
      and (
        coalesce(u.accepting_leads, true)
        or (u.leads_paused_until is not null and u.leads_paused_until <= p_now)
      )
  );
$$;
revoke all on function pose_private.sales_accepts_leads(uuid, timestamptz) from public, anon, authenticated;


-- Reapply the real Lead Management router with the mobile availability rule.
create or replace function pose_private.lead_route(p_lead uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  l public.leads;
  a public.lead_assignments;
  target_sales uuid;
  target_property uuid;
  fingerprint text;
  previous_fingerprint text;
  reason text;
  result jsonb;
  match_count integer;
  valid_count integer;
  best integer;
begin
  perform pg_advisory_xact_lock(740004, 1);
  select * into l from public.leads where id = p_lead for update;
  if not found or l.archived or l.status in ('CONVERTED', 'LOST') then
    return jsonb_build_object('reason', 'closed');
  end if;
  select * into a from public.lead_assignments where lead_id = p_lead and is_active for update;
  if a.id is not null then
    return jsonb_build_object('reason', 'assigned', 'unchanged', true, 'sales_id', a.sales_id);
  end if;
  select count(*), max(preference_score)
    into match_count, best
    from pose_private.lead_matches(p_lead);
  select count(*)
    into valid_count
    from pose_private.lead_matches(p_lead) m
    where m.owner_valid
      and m.preference_score = best
      and pose_private.sales_accepts_leads(m.sales_id);
  with sellers as (
    select m.sales_id, min(m.property_id::text)::uuid as property_id
    from pose_private.lead_matches(p_lead) m
    where m.owner_valid
      and m.preference_score = best
      and pose_private.sales_accepts_leads(m.sales_id)
    group by m.sales_id
  )
  select s.sales_id, s.property_id
    into target_sales, target_property
    from sellers s
    order by (
      select count(*)
      from public.lead_assignments x
      join public.leads y on y.id = x.lead_id
      where x.is_active
        and x.sales_id = s.sales_id
        and not y.archived
        and y.status not in ('CONVERTED', 'LOST')
    ),
    (
      select max(created_at)
      from public.lead_events
      where action in ('lead_auto_assigned', 'm04_auto_assigned')
        and after_data->>'sales_id' = s.sales_id::text
    ) asc nulls first,
    s.sales_id
    limit 1;
  reason := case
    when exists (
      select 1 from public.ai_extracted_preferences
      where lead_id = p_lead and status = 'Conflict'
    ) then 'needs_review'
    when not pose_private.lead_ready(p_lead) then 'missing_information'
    when match_count = 0 then 'no_matching_property'
    when valid_count = 0 then 'no_valid_owner'
    else 'matched'
  end;
  select md5(jsonb_build_object(
    'needs', l.needs,
    'min', l.budget_min,
    'max', l.budget_max,
    'type', l.preferred_property_type,
    'location', l.preferred_location,
    'status', l.status,
    'assignment_id', a.id,
    'accepted', pose_private.lead_is_accepted(a.id),
    'reason', reason,
    'matches', (
      select coalesce(jsonb_agg(to_jsonb(m) order by property_id), '[]')
      from pose_private.lead_matches(p_lead) m
    ),
    'availability', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'sales_id', m.sales_id,
            'accepts', pose_private.sales_accepts_leads(m.sales_id)
          ) order by m.sales_id
        ),
        '[]'
      )
      from pose_private.lead_matches(p_lead) m
    )
  )::text) into fingerprint;
  select after_data->>'fingerprint'
    into previous_fingerprint
    from public.lead_events
    where lead_id = p_lead
      and action in ('lead_route_evaluated', 'm04_route_evaluated')
    order by created_at desc, id desc
    limit 1;
  if fingerprint = previous_fingerprint then
    return jsonb_build_object('reason', reason, 'unchanged', true);
  end if;
  if reason = 'matched' then
    perform pose_private.lead_assign(
      p_lead, target_sales, target_property, null, 'System',
      'Phân công theo BĐS phù hợp', true
    );
  end if;
  result := jsonb_build_object(
    'reason', reason,
    'fingerprint', fingerprint,
    'property_id', target_property,
    'sales_id', target_sales,
    'matches', match_count,
    'evaluated_at', now()
  );
  insert into public.lead_events(lead_id, actor_kind, action, after_data)
    values (p_lead, 'System', 'lead_route_evaluated', result);
  return result;
end $$;

create or replace function pose_private.lead_route_batch(p_limit integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  job record;
  result jsonb;
  processed integer := 0;
  failed integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'LEAD_SYSTEM_REQUIRED' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'LEAD_INVALID_LIMIT' using errcode = '22023';
  end if;
  update public.users
  set accepting_leads = true,
      leads_paused_until = null,
      leads_paused_reason = null
  where accepting_leads = false
    and leads_paused_until is not null
    and leads_paused_until <= now();
  perform pg_advisory_xact_lock(740004, 1);
  for job in
    select * from pose_private.lead_routing_queue
    where not_before <= now()
    order by requested_at, lead_id
    limit p_limit
    for update skip locked
  loop
    begin
      result := pose_private.lead_route(job.lead_id);
      if result->>'reason' = 'no_valid_owner' then
        update pose_private.lead_routing_queue
        set not_before = now() + interval '15 seconds'
        where lead_id = job.lead_id;
      else
        delete from pose_private.lead_routing_queue where lead_id = job.lead_id;
      end if;
      processed := processed + 1;
    exception when others then
      update pose_private.lead_routing_queue
      set attempts = attempts + 1,
          last_error = sqlstate,
          not_before = now() + least(
            interval '1 hour',
            interval '30 seconds' * power(2, least(attempts, 7))
          )
      where lead_id = job.lead_id;
      failed := failed + 1;
    end;
  end loop;
  return jsonb_build_object('processed', processed, 'failed', failed);
end $$;

create or replace function public.pose_lead_route_batch(p_limit integer default 25)
returns jsonb language sql security definer set search_path='' as $$
  select pose_private.lead_route_batch(p_limit);
$$;
revoke all on function public.pose_lead_route_batch(integer) from public, anon, authenticated;
grant execute on function public.pose_lead_route_batch(integer) to service_role;

drop trigger if exists lead_route_sales on public.users;
create trigger lead_route_sales
after update of role, account_status, banned_until, email_verified,
  accepting_leads, leads_paused_until on public.users
for each row execute function pose_private.lead_catalog_changed();

create or replace function pose_private.ai_lead_assignee(p_lead uuid) returns uuid
language sql stable security definer set search_path='' as $$
  select a.sales_id
  from public.lead_assignments a
  where a.lead_id = p_lead
    and a.is_active
  order by a.assigned_at desc, a.id
  limit 1;
$$;
revoke all on function pose_private.ai_lead_assignee(uuid) from public, anon, authenticated;

create or replace function pose_private.conversation_role() returns text
language sql stable security definer set search_path='' as $$
  select pose_private.pose_access_context()->>'role';
$$;
create or replace function pose_private.conversation_customer() returns uuid
language sql stable security definer set search_path='' as $$
  select id from public.customers where auth_user_id = auth.uid();
$$;
create or replace function pose_private.conversation_sales() returns uuid
language sql stable security definer set search_path='' as $$
  select id from public.users where auth_user_id = auth.uid() and role = 'Sales';
$$;

create or replace function pose_private.conversation_allowed(p_conversation uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.conversations x
    where x.id = p_conversation
      and (
        (pose_private.conversation_role() = 'User' and x.customer_id = pose_private.conversation_customer()
          and (
            exists (
              select 1 from public.lead_assignments a
              where a.lead_id = x.lead_id
                and a.sales_id = x.sales_id
                and a.is_active
            )
            or exists (
              select 1 from public.appointments ap
              where ap.customer_id = x.customer_id
                and ap.sales_id = x.sales_id
            )
          )
        )
        or (pose_private.conversation_role() = 'Sales' and x.sales_id = pose_private.conversation_sales()
          and exists (select 1 from public.lead_assignments a join public.leads l on l.id = a.lead_id
            where a.lead_id = x.lead_id and a.sales_id = x.sales_id and a.is_active and l.customer_id = x.customer_id))
      )
  );
$$;

create or replace function pose_private.conversation_item(p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'id', c.id,
    'counterpart', case when pose_private.conversation_role() = 'User'
      then jsonb_build_object('name', coalesce(u.full_name, 'Chuyên viên'), 'role', 'Sales')
      else jsonb_build_object('name', coalesce(cu.full_name, 'Khách hàng'), 'role', 'User') end,
    'property', case when p.id is null then null else jsonb_build_object('id', p.id, 'name', p.name) end,
    'lastMessage', case when c.last_message_at is null then null else jsonb_build_object(
      'kind', (
        select m.kind from public.conversation_messages m
        where m.conversation_id = c.id
        order by m.created_at desc, m.id desc limit 1
      ),
      'preview', c.last_message_preview, 'createdAt', c.last_message_at,
      'mine', (
        select m.sender_auth_id = auth.uid()
        from public.conversation_messages m
        where m.conversation_id = c.id
        order by m.created_at desc, m.id desc limit 1
      )) end,
    'unreadCount', (
      select count(*) from public.conversation_messages m
      where m.conversation_id = c.id
        and m.sender_auth_id <> auth.uid()
        and m.created_at > coalesce(
          case when pose_private.conversation_role() = 'User'
            then c.customer_last_read_at else c.sales_last_read_at end,
          '-infinity'::timestamptz
        )
    )
  )
  from public.conversations c
  join public.customers cu on cu.id = c.customer_id
  join public.users u on u.id = c.sales_id
  left join public.property_products p on p.id = c.property_id
  where c.id = p_id;
$$;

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
    if customer is null then raise exception 'FORBIDDEN' using errcode='42501'; end if;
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
    or (pose_private.conversation_role()='Sales' and c.sales_id=pose_private.conversation_sales());
$$;

create or replace function public.pose_mobile_conversation_messages(
  p_conversation uuid,
  p_before text default null,
  p_limit integer default 30
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare stamp timestamptz; mid uuid; items jsonb; next_cursor text;
begin
  if not pose_private.conversation_allowed(p_conversation) or p_limit not between 1 and 50 then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_before is not null then
    begin
      stamp := split_part(p_before, '|', 1)::timestamptz;
      mid := split_part(p_before, '|', 2)::uuid;
    exception when others then
      raise exception 'INVALID_INPUT' using errcode = '22023';
    end;
  end if;
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', x.id, 'kind', x.kind, 'body', x.body,
        'propertyId', x.property_id, 'appointmentId', x.appointment_id,
        'attachmentPath', x.attachment_path,
        'createdAt', x.created_at, 'mine', x.sender_auth_id = auth.uid()
      ) order by x.created_at desc, x.id desc
    ),
    '[]'::jsonb
  ) into items
  from (
    select m.* from public.conversation_messages m
    where m.conversation_id = p_conversation
      and (p_before is null or (m.created_at, m.id) < (stamp, mid))
    order by m.created_at desc, m.id desc
    limit p_limit
  ) x;
  select x.created_at, x.id into stamp, mid
  from (
    select m.created_at, m.id from public.conversation_messages m
    where m.conversation_id = p_conversation
      and (p_before is null or (m.created_at, m.id) < (stamp, mid))
    order by m.created_at desc, m.id desc
    limit p_limit
  ) x
  order by x.created_at asc, x.id asc
  limit 1;
  if mid is not null and jsonb_array_length(items)=p_limit then next_cursor:=stamp::text||'|'||mid::text; end if;
  return jsonb_build_object('items',items,'nextCursor',next_cursor);
end $$;

create or replace function public.pose_mobile_conversation_message(
  p_conversation uuid,
  p_client_id uuid,
  p_kind text,
  p_body text default null,
  p_property_id uuid default null,
  p_appointment_id uuid default null
)
returns jsonb language plpgsql security definer set search_path='' as $$
  declare
    role text := pose_private.conversation_role();
    sender uuid := auth.uid();
    c public.conversations;
    message public.conversation_messages;
    preview text;
begin
  if role not in ('User', 'Sales') or not pose_private.conversation_allowed(p_conversation) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_kind not in ('text', 'property', 'appointment')
    or p_kind = 'text' and (
      p_body is null or char_length(btrim(p_body)) = 0 or char_length(p_body) > 2000
    ) then
    raise exception 'INVALID_INPUT' using errcode = '22023';
  end if;
  select * into c from public.conversations where id=p_conversation for update;
  if p_kind = 'property' and not exists(
    select 1 from public.property_public_catalog where id = p_property_id
  ) then
    raise exception 'INVALID_INPUT' using errcode = '22023';
  end if;
  if p_kind = 'appointment' and not exists(
    select 1 from public.appointments a
    where a.id = p_appointment_id
      and a.customer_id = c.customer_id
      and a.sales_id = c.sales_id
  ) then
    raise exception 'INVALID_INPUT' using errcode = '22023';
  end if;
  insert into public.conversation_messages(
    conversation_id, sender_auth_id, sender_role, kind, body,
    property_id, appointment_id, client_id
  )
    values(p_conversation,sender,role,p_kind,nullif(btrim(p_body),''),p_property_id,p_appointment_id,p_client_id)
    on conflict(conversation_id,client_id) do update set client_id=excluded.client_id returning * into message;
  preview := case
    when message.kind = 'text' then left(message.body, 120)
    when message.kind = 'property' then pose_private.notification_property_name(message.property_id)
    else 'Đã gửi một lịch hẹn'
  end;
  update public.conversations
  set last_message_at = message.created_at,
      last_message_preview = preview
  where id = p_conversation;
  return jsonb_build_object(
    'id', message.id, 'conversationId', message.conversation_id,
    'kind', message.kind, 'body', message.body,
    'propertyId', message.property_id, 'appointmentId', message.appointment_id,
    'createdAt', message.created_at, 'mine', true,
    'senderAuthId', message.sender_auth_id,
    'senderRole', message.sender_role,
    'customerAuthId', (select auth_user_id from public.customers where id = c.customer_id),
    'salesAuthId', (select auth_user_id from public.users where id = c.sales_id)
  );
end $$;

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
    or p_path not like p_conversation::text || '/%' then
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

create or replace function public.pose_mobile_conversation_read(p_conversation uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare role text:=pose_private.conversation_role(); stamp timestamptz:=now(); c public.conversations;
begin
  if not pose_private.conversation_allowed(p_conversation) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  update public.conversations set customer_last_read_at=case when role='User' then stamp else customer_last_read_at end,
    sales_last_read_at = case when role='Sales' then stamp else sales_last_read_at end
  where id = p_conversation
  returning * into c;
  return jsonb_build_object(
    'conversationId', p_conversation, 'readerRole', role, 'readAt', stamp,
    'senderAuthId', auth.uid(),
    'customerAuthId', (select auth_user_id from public.customers where id = c.customer_id),
    'salesAuthId', (select auth_user_id from public.users where id = c.sales_id)
  );
end $$;

create or replace function public.pose_mobile_conversation_member(p_conversation uuid) returns boolean
language sql security definer set search_path='' as $$ select pose_private.conversation_allowed(p_conversation); $$;
create or replace function public.pose_mobile_conversation_other(p_conversation uuid) returns uuid
language sql security definer set search_path='' as $$
  select case when pose_private.conversation_role()='User' then u.auth_user_id else c.auth_user_id end
  from public.conversations x join public.customers c on c.id=x.customer_id join public.users u on u.id=x.sales_id
  where x.id=p_conversation and pose_private.conversation_allowed(p_conversation);
$$;

create or replace function public.pose_sales_availability() returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object(
    'accepting', pose_private.sales_accepts_leads(pose_private.conversation_sales()),
    'pausedUntil', leads_paused_until,
    'reason', leads_paused_reason
  ) from public.users where id = pose_private.conversation_sales();
$$;
create or replace function public.pose_sales_availability_update(
  p_accepting boolean,
  p_paused_until timestamptz default null,
  p_reason text default null
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare sid uuid:=pose_private.conversation_sales(); effective boolean;
begin
  if pose_private.conversation_role() <> 'Sales' or sid is null then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if not p_accepting and (
    p_paused_until is null
    or p_paused_until <= now()
    or p_paused_until > now() + interval '30 days'
  ) then
    raise exception 'INVALID_INPUT' using errcode = '22023';
  end if;
  update public.users
  set accepting_leads = p_accepting,
      leads_paused_until = case when p_accepting then null else p_paused_until end,
      leads_paused_reason = case when p_accepting
        then null else nullif(left(btrim(coalesce(p_reason, '')), 200), '') end
  where id = sid;
  select pose_private.sales_accepts_leads(sid) into effective;
  return jsonb_build_object(
    'accepting', effective,
    'pausedUntil', (select leads_paused_until from public.users where id = sid),
    'reason', (select leads_paused_reason from public.users where id = sid)
  );
end $$;

create or replace function pose_private.notification_message() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient uuid; sender_name text; preview text;
begin
  begin
    select case when new.sender_role='User' then u.auth_user_id else c.auth_user_id end,
      case when new.sender_role='User' then c.full_name else u.full_name end
      into recipient, sender_name
      from public.conversations x
      join public.customers c on c.id = x.customer_id
      join public.users u on u.id = x.sales_id
      where x.id = new.conversation_id;
    preview := case
      when new.kind = 'text' then left(new.body, 120)
      when new.kind = 'image' then 'Đã gửi một hình ảnh'
      when new.kind = 'property' then pose_private.notification_property_name(new.property_id)
      else 'Đã gửi một lịch hẹn'
    end;
    perform pose_private.create_notification(
      recipient,
      'message',
      coalesce(sender_name, 'Tin nhắn mới'),
      preview,
      jsonb_build_object('screen', 'conversation', 'id', new.conversation_id),
      'message:' || new.id
    );
  exception when others then raise warning 'message notification skipped: %',sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists mobile_notification_message on public.conversation_messages;
create trigger mobile_notification_message
  after insert on public.conversation_messages
  for each row execute function pose_private.notification_message();

-- Keep all RPCs above the only supported client access path.
revoke all on function
  public.pose_mobile_conversation_create(uuid, uuid),
  public.pose_mobile_conversations(text, integer),
  public.pose_mobile_conversations_unread_count(),
  public.pose_mobile_conversation_messages(uuid, text, integer),
  public.pose_mobile_conversation_message(uuid, uuid, text, text, uuid, uuid),
  public.pose_mobile_conversation_image(uuid, uuid, uuid, text),
  public.pose_mobile_conversation_read(uuid),
  public.pose_mobile_conversation_member(uuid),
  public.pose_mobile_conversation_other(uuid),
  public.pose_sales_availability(),
  public.pose_sales_availability_update(boolean, timestamptz, text)
from public, anon;
grant execute on function
  public.pose_mobile_conversation_create(uuid, uuid),
  public.pose_mobile_conversations(text, integer),
  public.pose_mobile_conversations_unread_count(),
  public.pose_mobile_conversation_messages(uuid, text, integer),
  public.pose_mobile_conversation_message(uuid, uuid, text, text, uuid, uuid),
  public.pose_mobile_conversation_image(uuid, uuid, uuid, text),
  public.pose_mobile_conversation_read(uuid),
  public.pose_mobile_conversation_member(uuid),
  public.pose_mobile_conversation_other(uuid),
  public.pose_sales_availability(),
  public.pose_sales_availability_update(boolean, timestamptz, text)
to authenticated;

do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
      values (
        'conversation-images', 'conversation-images', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp']
      )
      on conflict (id) do nothing;
    if to_regclass('storage.objects') is not null then
      execute 'drop policy if exists conversation_images_insert on storage.objects';
      execute 'drop policy if exists conversation_images_read on storage.objects';
      execute 'drop policy if exists conversation_images_backend on storage.objects';
      execute $policy$create policy conversation_images_backend on storage.objects for all to service_role
        using (bucket_id = 'conversation-images')
        with check (bucket_id = 'conversation-images')$policy$;
    end if;
  end if;
end $$;

commit;
