begin;

-- Apply after 20261217090000_ai_behavior_review_marketing_email.sql.
-- The AI agent now decides which listings each customer receives:
--   1. SQL shortlists up to 15 related listings, compared with each listing the
--      customer interacted with (seed) rather than one merged profile.
--   2. The agent picks 0-5 (instant: 0-1) and writes one reason per listing.
--   3. A selection the agent has not answered within 10 minutes is resolved by rule.

alter table pose_private.marketing_email_outbox add column pick_reasons jsonb not null default '{}';

create table pose_private.marketing_selections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('Instant','Digest')),
  reason text not null check (reason in ('New','PriceDrop','Digest')),
  candidate_ids uuid[] not null check (cardinality(candidate_ids) between 1 and 15),
  status text not null default 'Pending' check (status in ('Pending','Done','Cancelled')),
  attempts integer not null default 0,
  created_at timestamptz not null default clock_timestamp(),
  claimed_at timestamptz,
  decided_at timestamptz,
  decided_by text check (decided_by in ('AI','Rule'))
);
create index marketing_selections_pending_idx on pose_private.marketing_selections(created_at) where status='Pending';
create index marketing_selections_user_idx on pose_private.marketing_selections(user_id,kind,status);
alter table pose_private.marketing_selections enable row level security;
revoke all on pose_private.marketing_selections from public,anon,authenticated;

-- Leaving marketing (switch, unsubscribe or analysis off) stops queued work too.
create function pose_private.marketing_permission_removed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update pose_private.marketing_selections set status='Cancelled' where user_id=old.user_id and status='Pending';
  update pose_private.marketing_email_outbox set status='Cancelled' where user_id=old.user_id and status='Pending';
  return old;
end $$;
create trigger marketing_permission_removed after delete on pose_private.marketing_email_permissions
  for each row execute function pose_private.marketing_permission_removed();

-- ---------------------------------------------------------------------------
-- Shortlist
-- ---------------------------------------------------------------------------

-- Listings the customer interacted with in 14 days, weighted by how strong the interest was.
create function pose_private.marketing_seeds(p_user uuid)
returns table(property_id uuid,property_type text,transaction_type text,area text,price numeric,bedrooms integer,weight integer)
language sql stable set search_path='' as $$
  select p.id,p.property_type,coalesce(p.transaction_type,'Sale'),lower(btrim(split_part(p.location,',',1))),p.price,p.bedrooms,
    case when bool_or(s.kind in ('booking','chat_price')) then 3
      when bool_or(s.kind in ('favorite','chat_detail')) or count(distinct s.local_day)>=2 then 2
      else 1 end
  from pose_private.lead_behavior_signals s join public.property_products p on p.id=s.property_id
  where s.user_id=p_user and s.occurred_at>=now()-interval '14 days'
  group by p.id,p.property_type,p.transaction_type,p.location,p.price,p.bedrooms;
$$;

-- A listing can be offered when it is on sale and the customer has neither seen nor received it.
create function pose_private.marketing_offerable(p_user uuid,p_property uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from public.property_products p
    where p.id=p_property and p.publication='Published' and p.availability='Available'
      and exists(select 1 from public.property_public_catalog c where c.id=p.id))
    and not exists(select 1 from pose_private.marketing_sent_properties x where x.user_id=p_user and x.property_id=p_property)
    and not exists(select 1 from pose_private.lead_behavior_signals x where x.user_id=p_user and x.property_id=p_property);
$$;

-- Similarity to one seed: same type, same first address part (exact), price within 30%,
-- bedrooms within one. Related means at least 2 of 4 with a seed of the same transaction type.
-- Relevance is the best similarity times that seed's interest weight.
create function pose_private.marketing_candidates(p_user uuid,p_only uuid default null,p_limit integer default 15)
returns table(property_id uuid,relevance integer)
language sql stable set search_path='' as $$
  with seeds as (select * from pose_private.marketing_seeds(p_user)),
  pool as (
    select p.id,p.property_type,coalesce(p.transaction_type,'Sale') transaction_type,
      lower(btrim(split_part(p.location,',',1))) area,p.price,p.bedrooms,p.updated_at
    from public.property_products p
    where (p_only is null or p.id=p_only) and p.publication='Published' and p.availability='Available'
      and pose_private.marketing_offerable(p_user,p.id)
  ),
  scored as (
    select pool.id,max(m.sim*s.weight)::integer relevance,max(pool.updated_at) updated_at
    from pool join seeds s on s.transaction_type=pool.transaction_type
    cross join lateral (select
        coalesce(pool.property_type=s.property_type,false)::integer
      + coalesce(pool.area=s.area and s.area<>'',false)::integer
      + coalesce(pool.price between s.price*0.7 and s.price*1.3,false)::integer
      + coalesce(abs(pool.bedrooms-s.bedrooms)<=1,false)::integer as sim) m
    where m.sim>=2
    group by pool.id
  )
  select id,relevance from scored order by relevance desc,updated_at desc,id limit greatest(1,least(coalesce(p_limit,15),15));
$$;

-- ---------------------------------------------------------------------------
-- Queue the chosen listings
-- ---------------------------------------------------------------------------

create function pose_private.marketing_finish(p_selection uuid,p_picks uuid[],p_reasons jsonb,p_by text,p_now timestamptz)
returns uuid language plpgsql set search_path='' as $$
declare sel pose_private.marketing_selections; chosen uuid[]; box uuid;
begin
  select * into sel from pose_private.marketing_selections where id=p_selection and status='Pending' for update;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(sel.user_id::text,7));
  -- Only listings that were offered to the agent and are still offerable, in the agent's order.
  select array_agg(x order by o) into chosen from (
    select distinct on (x) x,o from unnest(coalesce(p_picks,'{}'::uuid[])) with ordinality u(x,o)
    where x=any(sel.candidate_ids) and pose_private.marketing_offerable(sel.user_id,x)
    order by x,o
  ) t;
  chosen:=chosen[1:case when sel.kind='Instant' then 1 else 5 end];
  if cardinality(chosen)>0 then
    insert into pose_private.marketing_email_outbox(user_id,kind,reason,property_ids,pick_reasons)
    values(sel.user_id,sel.kind,sel.reason,chosen,
      coalesce((select jsonb_object_agg(k,v) from jsonb_each_text(coalesce(p_reasons,'{}')) r(k,v)
        where k::uuid=any(chosen)),'{}'))
    returning id into box;
    insert into pose_private.marketing_sent_properties select sel.user_id,x,box from unnest(chosen) x;
  end if;
  update pose_private.marketing_selections set status='Done',decided_at=p_now,decided_by=p_by where id=sel.id;
  return box;
end $$;

-- Fallback when the agent is unavailable: only strong matches (relevance 3+), no reasons.
create function pose_private.marketing_resolve_by_rule(p_selection uuid,p_now timestamptz) returns uuid
language plpgsql set search_path='' as $$
declare sel pose_private.marketing_selections; picks uuid[];
begin
  select * into sel from pose_private.marketing_selections where id=p_selection;
  select array_agg(c.property_id order by c.relevance desc) into picks
    from pose_private.marketing_candidates(sel.user_id,null,15) c
    where c.relevance>=3 and c.property_id=any(sel.candidate_ids);
  return pose_private.marketing_finish(p_selection,picks,'{}',  'Rule',p_now);
end $$;

-- ---------------------------------------------------------------------------
-- Planner (replaces the rule-only planner of the previous migration)
-- ---------------------------------------------------------------------------

create or replace function public.pose_system_marketing_plan(p_instant_cooldown interval default interval '72 hours',
  p_digest_interval interval default interval '7 days',p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path='' as $$
declare ev record; r record; sel record; stamp timestamptz:=clock_timestamp(); picks uuid[];
  lim integer:=least(100,greatest(1,coalesce(p_limit,20))); instant integer:=0; digest integer:=0; ruled integer:=0;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  if p_instant_cooldown is null or p_digest_interval is null
    or p_instant_cooldown<interval '1 minute' or p_digest_interval<interval '1 minute' then
    raise exception 'INVALID_INPUT' using errcode='22023'; end if;

  -- 1. Selections the agent has not answered for 10 minutes are decided by rule.
  for sel in select id from pose_private.marketing_selections
    where status='Pending' and created_at<stamp-interval '10 minutes'
    order by created_at limit lim for update skip locked loop
    perform pose_private.marketing_resolve_by_rule(sel.id,stamp);
    ruled:=ruled+1;
  end loop;

  -- 2. Instant: a new or cheaper listing related to what a customer looked at.
  for ev in select e.id,e.property_id,e.kind,e.created_at,p.publication,p.availability
    from pose_private.marketing_property_events e join public.property_products p on p.id=e.property_id
    where e.processed_at is null order by e.id limit lim for update of e skip locked loop
    if ev.publication='Published' and ev.availability='Available' and ev.created_at>=stamp-interval '3 days' then
      for r in select * from pose_private.marketing_recipients() loop
        perform pg_advisory_xact_lock(hashtextextended(r.user_id::text,7));
        continue when exists(select 1 from pose_private.marketing_selections s
          where s.user_id=r.user_id and s.kind='Instant' and s.status='Pending');
        continue when exists(select 1 from pose_private.marketing_email_outbox o where o.user_id=r.user_id
          and o.kind='Instant' and o.status<>'Cancelled' and o.created_at>stamp-p_instant_cooldown);
        continue when not exists(select 1 from pose_private.marketing_candidates(r.user_id,ev.property_id,1));
        insert into pose_private.marketing_selections(user_id,kind,reason,candidate_ids)
          values(r.user_id,'Instant',ev.kind,array[ev.property_id]);
        instant:=instant+1;
      end loop;
    end if;
    update pose_private.marketing_property_events set processed_at=stamp where id=ev.id;
  end loop;

  -- 3. Digest: shortlist up to 15 related listings for the agent.
  for r in select * from pose_private.marketing_recipients() x
    where coalesce(x.last_digest_at,x.enabled_at)<=stamp-p_digest_interval
    order by coalesce(x.last_digest_at,x.enabled_at) limit lim loop
    perform pg_advisory_xact_lock(hashtextextended(r.user_id::text,7));
    update pose_private.marketing_email_permissions set last_digest_at=stamp where user_id=r.user_id;
    continue when exists(select 1 from pose_private.marketing_selections s
      where s.user_id=r.user_id and s.kind='Digest' and s.status='Pending');
    select array_agg(property_id order by relevance desc) into picks from pose_private.marketing_candidates(r.user_id,null,15);
    continue when picks is null;
    insert into pose_private.marketing_selections(user_id,kind,reason,candidate_ids) values(r.user_id,'Digest','Digest',picks);
    digest:=digest+1;
  end loop;
  return jsonb_build_object('instant',instant,'digest',digest,'ruled',ruled);
end $$;

-- ---------------------------------------------------------------------------
-- Agent interface (no name, phone or email reaches the model)
-- ---------------------------------------------------------------------------

create function pose_private.marketing_listing(p public.property_products) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('code',p.code,'name',p.name,'property_type',p.property_type,
    'transaction_type',p.transaction_type,'location',p.location,'price',p.price,'area',p.area,'bedrooms',p.bedrooms);
$$;

create function public.pose_system_marketing_selections_claim(p_limit integer default 5) returns jsonb
language plpgsql security definer set search_path='' as $$
declare sel record; stamp timestamptz:=clock_timestamp(); items jsonb:='[]';
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  for sel in select * from pose_private.marketing_selections
    where status='Pending' and (claimed_at is null or claimed_at<stamp-interval '2 minutes')
    order by created_at limit least(10,greatest(1,coalesce(p_limit,5))) for update skip locked loop
    if not exists(select 1 from pose_private.marketing_recipients() x where x.user_id=sel.user_id) then
      update pose_private.marketing_selections set status='Cancelled' where id=sel.id; continue;
    end if;
    update pose_private.marketing_selections set claimed_at=stamp,attempts=attempts+1 where id=sel.id;
    items:=items||jsonb_build_array(jsonb_build_object(
      'id',sel.id,'kind',sel.kind,'reason',sel.reason,'max_picks',case when sel.kind='Instant' then 1 else 5 end,
      'interests',(select coalesce(jsonb_agg(x.item order by x.last_at desc),'[]') from (
        select pose_private.marketing_listing(p)||jsonb_build_object('actions',jsonb_agg(distinct s.kind),
          'days',count(distinct s.local_day)) item,max(s.occurred_at) last_at
        from pose_private.lead_behavior_signals s join public.property_products p on p.id=s.property_id
        where s.user_id=sel.user_id and s.occurred_at>=stamp-interval '14 days'
        group by p.id order by max(s.occurred_at) desc limit 10) x),
      'candidates',(select coalesce(jsonb_agg(pose_private.marketing_listing(p) order by array_position(sel.candidate_ids,p.id)),'[]')
        from public.property_products p where p.id=any(sel.candidate_ids)
          and pose_private.marketing_offerable(sel.user_id,p.id))));
  end loop;
  return jsonb_build_object('items',items);
end $$;

-- p_picks: [{"code": "...", "reason": "..."}] using the codes the agent was shown.
create function public.pose_system_marketing_select(p_id uuid,p_picks jsonb,p_profile jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare sel pose_private.marketing_selections; ids uuid[]; reasons jsonb; box uuid; stamp timestamptz:=clock_timestamp();
begin
  if auth.role() is distinct from 'service_role' then raise exception 'SYSTEM_REQUIRED' using errcode='42501'; end if;
  if jsonb_typeof(p_picks) is distinct from 'array' or jsonb_array_length(p_picks)>5
    or exists(select 1 from jsonb_array_elements(p_picks) e where jsonb_typeof(e)<>'object'
      or exists(select 1 from jsonb_object_keys(e) k where k not in ('code','reason'))
      or jsonb_typeof(e->'code') is distinct from 'string'
      or char_length(btrim(coalesce(e->>'reason',''))) not between 3 and 300)
    or (p_profile is not null and not pose_private.interest_profile_valid(p_profile)) then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  select * into sel from pose_private.marketing_selections where id=p_id and status='Pending' for update;
  if not found then return jsonb_build_object('queued',false,'stale',true); end if;
  select array_agg(p.id order by e.o),jsonb_object_agg(p.id::text,btrim(e.v->>'reason'))
    into ids,reasons
    from jsonb_array_elements(p_picks) with ordinality e(v,o)
    join public.property_products p on p.code=e.v->>'code' and p.id=any(sel.candidate_ids);
  if p_profile is not null and exists(select 1 from pose_private.lead_behavior_permissions where user_id=sel.user_id) then
    insert into pose_private.customer_interest_profiles values(sel.user_id,p_profile,'AI',stamp)
    on conflict(user_id) do update set profile=excluded.profile,source=excluded.source,updated_at=excluded.updated_at;
  end if;
  box:=pose_private.marketing_finish(sel.id,ids,reasons,'AI',stamp);
  return jsonb_build_object('queued',box is not null,'stale',false);
end $$;

-- Sending now carries the agent's reason for each listing.
create or replace function public.pose_system_marketing_claim(p_limit integer default 10) returns jsonb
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

revoke execute on function pose_private.marketing_permission_removed(),pose_private.marketing_seeds(uuid),
  pose_private.marketing_offerable(uuid,uuid),pose_private.marketing_candidates(uuid,uuid,integer),
  pose_private.marketing_finish(uuid,uuid[],jsonb,text,timestamptz),pose_private.marketing_resolve_by_rule(uuid,timestamptz),
  pose_private.marketing_listing(public.property_products)
from public,anon,authenticated;
revoke all on function public.pose_system_marketing_selections_claim(integer),
  public.pose_system_marketing_select(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.pose_system_marketing_selections_claim(integer),
  public.pose_system_marketing_select(uuid,jsonb,jsonb) to service_role;

commit;
