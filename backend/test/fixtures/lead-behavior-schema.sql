-- Minimal base schema for testing the real migration in PostgreSQL (PGlite).
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create schema pose_private;
grant usage on schema auth,pose_private to anon,authenticated,service_role;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
create table auth.users (
  id uuid primary key, email text, phone text, phone_confirmed_at timestamptz, email_confirmed_at timestamptz,
  raw_app_meta_data jsonb not null default '{}', is_anonymous boolean not null default false, banned_until timestamptz
);
create table public.account_profiles (user_id uuid primary key references auth.users, display_name text, contact_phone text);
create table public.customers (
  id uuid primary key default gen_random_uuid(), full_name varchar(255) not null, phone varchar(20) not null unique,
  email text, source varchar(100),
  auth_user_id uuid unique references auth.users, phone_verified_at timestamptz
);
create table public.users (id uuid primary key, full_name text, role text, account_status text);
create table public.property_products (id uuid primary key, code text, name text, location text, publication text, availability text);
create view public.property_public_catalog as
  select * from public.property_products where publication='Published';
create table public.property_views (
  customer_id uuid, user_id uuid, property_id uuid, viewed_on date, created_at timestamptz default now(),
  unique(user_id,property_id,viewed_on)
);
create table public.customer_property_favorites (user_id uuid, property_id uuid, primary key(user_id,property_id));
create type public.lead_status as enum ('NEW','CONTACTED','QUALIFIED','FOLLOW_UP','CONVERTED','LOST');
create table public.leads (
  id uuid primary key default gen_random_uuid(), customer_id uuid not null references public.customers,
  source text not null default 'Inquiry' check (source in ('Inquiry','WebChat','Call','Manual','Import')),
  status public.lead_status not null default 'NEW', archived boolean not null default false, needs jsonb not null default '{}',
  version integer default 0, lead_score integer, score_evidence jsonb
);
create unique index leads_one_open_customer_idx on public.leads(customer_id) where status not in ('CONVERTED','LOST');
create table public.lead_events (
  id uuid primary key default gen_random_uuid(), lead_id uuid not null references public.leads, actor_id uuid,
  actor_kind text, action text, reason text, before_data jsonb, after_data jsonb, created_at timestamptz default now()
);
create table public.lead_assignments (id uuid primary key default gen_random_uuid(), lead_id uuid, sales_id uuid, is_active boolean);
create table public.property_sales_owners (property_id uuid, sales_id uuid);
create type public.appointment_status as enum ('SCHEDULED','CONFIRMED','COMPLETED','CANCELLED','NO_SHOW');
create table public.appointments (
  id uuid primary key default gen_random_uuid(), lead_id uuid references public.leads,
  customer_id uuid references public.customers, sales_id uuid references public.users, property_id uuid references public.property_products,
  appointment_time timestamptz not null, ends_at timestamptz, title text, channel text, location text,
  status public.appointment_status not null default 'SCHEDULED', notes text, result text default '', cancel_reason text default '',
  source text check (source in ('AI','User','Sales','Admin')), idempotency_key text unique,
  payload_fingerprint text, created_by uuid, version integer default 0, created_at timestamptz default now(), updated_at timestamptz
);
create table public.appointment_events (
  appointment_id uuid, actor_id uuid, actor_role text, action text, reason text, before_data jsonb, after_data jsonb
);
create table pose_private.appointment_calendars (sales_id uuid primary key, revision integer);
create table public.property_history (
  entity_kind text, entity_id uuid, actor_id uuid, action text, reason text, after_data jsonb, source text
);
create table public.property_inquiries (
  user_id uuid, source text, property_id uuid, property_name text, name text, phone text, email text, country text,
  channel text check (channel in ('Email','Phone')), preferred_time text, message text, status text, phone_verified boolean,
  consent jsonb, consent_evidence jsonb,
  request_key uuid not null, payload_fingerprint text, request_payload jsonb, customer_id uuid, lead_id uuid
);
create table public.lead_tasks (
  id uuid primary key default gen_random_uuid(), lead_id uuid not null references public.leads,
  kind text, priority text, assignee_id uuid, summary text, source text, idempotency_key text unique
);
create table public.ai_chat_sessions (
  id uuid primary key, user_id uuid, guest_token_hash text, lead_id uuid, store_transcript boolean default false,
  status text default 'Open', message_count integer default 0, last_message_at timestamptz,
  property_ids uuid[] default '{}', suggested_property_ids uuid[] default '{}'
);
create table public.ai_pending_actions (
  id uuid primary key, session_id uuid, user_id uuid, tool text, args jsonb, status text,
  expires_at timestamptz, decided_at timestamptz, result jsonb
);

create function pose_private.require_account() returns uuid language sql stable as $$ select auth.uid() $$;
create function pose_private.require_customer() returns uuid language sql stable as $$ select auth.uid() $$;
create function pose_private.pose_access_context() returns jsonb language sql stable as $$ select '{"role":"User"}'::jsonb $$;
create function pose_private.read_profile() returns jsonb language sql stable as $$
  select jsonb_build_object('name',p.display_name,'phone',p.contact_phone,
    'phoneVerified',u.phone_confirmed_at is not null and p.contact_phone=u.phone)
  from public.account_profiles p join auth.users u on u.id=p.user_id where p.user_id=auth.uid()
$$;
create function pose_private.lead_staff() returns text language sql stable as $$
  select case when exists(select 1 from public.users where id=auth.uid() and role='Sales') then 'Sales' else 'Admin' end
$$;
create function pose_private.lead_directory() returns uuid language sql stable as $$ select auth.uid() $$;
create function pose_private.lead_fold(text) returns text language sql immutable as $$ select lower($1) $$;
create function pose_private.lead_is_accepted(uuid) returns boolean language sql stable as $$ select false $$;
create function pose_private.lead_sales_valid(uuid) returns boolean language sql stable as $$ select true $$;
create function pose_private.ai_lead_assignee(uuid) returns uuid language sql stable as $$ select null::uuid $$;
create function pose_private.ai_interest_ids(uuid) returns uuid[] language sql stable as $$ select '{}'::uuid[] $$;
create function pose_private.appointment_ready(uuid) returns boolean language sql stable as $$ select true $$;
create function pose_private.appointment_filters(jsonb,integer,integer) returns void language sql stable as $$ select $$;
create function pose_private.appointment_validate(jsonb,text[]) returns void language sql as $$ select $$;
create function pose_private.ai_appointment_options(uuid,timestamptz) returns jsonb language sql stable as $$ select '{"sales":[]}'::jsonb $$;

-- Pre-existing public wrappers and grants targeted by the migration.
create function pose_private.record_property_view(p_property uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function pose_private.ai_create_appointment(p_property uuid,p_start timestamptz,p_end timestamptz,p_sales uuid,p_note text,p_session uuid,p_request_key text,p_phone text)
returns jsonb language sql as $$ select '{}'::jsonb $$;
create function pose_private.ai_handoff(p_session uuid,p_summary text,p_preferred_start timestamptz,p_preferred_end timestamptz,p_idempotency_key text)
returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.pose_record_property_view(uuid) returns jsonb language sql as $$ select pose_private.record_property_view($1) $$;
create function public.pose_ai_create_appointment(uuid,timestamptz,timestamptz,uuid,text,uuid,text,text)
returns jsonb language sql as $$ select pose_private.ai_create_appointment($1,$2,$3,$4,$5,$6,$7,$8) $$;
create function public.pose_ai_request_handoff(uuid,text,timestamptz,timestamptz,text)
returns jsonb language sql as $$ select pose_private.ai_handoff($1,$2,$3,$4,$5) $$;
create function pose_private.ai_pending_decide(p_action uuid,p_confirm boolean,p_consents jsonb default '{}'::jsonb)
returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.pose_ai_decide_pending(p_action uuid,p_confirm boolean,p_consents jsonb default '{}'::jsonb)
returns jsonb language sql as $$ select pose_private.ai_pending_decide(p_action,p_confirm,p_consents) $$;
revoke all on function pose_private.ai_pending_decide(uuid,boolean,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.pose_ai_decide_pending(uuid,boolean,jsonb) from public,anon;
grant execute on function public.pose_ai_decide_pending(uuid,boolean,jsonb) to authenticated,service_role;
create function public.pose_set_favorite(p_property uuid,p_saved boolean)
returns jsonb language plpgsql security definer as $$
begin
  if p_saved then insert into public.customer_property_favorites values(auth.uid(),p_property) on conflict do nothing; end if;
  return jsonb_build_object('saved',p_saved,'property_id',p_property);
end $$;
create function pose_private.submit_inquiry(jsonb,uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function pose_private.submit_browser_inquiry(jsonb,uuid,text) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function pose_private.confirm_inquiry(uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.pose_submit_inquiry(jsonb,uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.pose_submit_browser_inquiry(jsonb,uuid,text) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.pose_confirm_inquiry(uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
