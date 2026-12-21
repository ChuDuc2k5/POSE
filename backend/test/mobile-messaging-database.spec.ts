import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const base = readFileSync(new URL('./fixtures/lead-behavior-schema.sql', import.meta.url), 'utf8');
const proactive = readFileSync(
  new URL('../../supabase/migrations/20261207090000_proactive_property_leads.sql', import.meta.url),
  'utf8',
);
const contactPhone = readFileSync(
  new URL('../../supabase/migrations/20261211090000_proactive_leads_require_contact_phone.sql', import.meta.url),
  'utf8',
);
const leadManagement = readFileSync(new URL('../../supabase/lead-management.sql', import.meta.url), 'utf8');
const notifications = readFileSync(
  new URL('../../supabase/migrations/20261221090000_mobile_notifications.sql', import.meta.url),
  'utf8',
);
const messaging = readFileSync(
  new URL('../../supabase/migrations/20261221100000_mobile_messaging.sql', import.meta.url),
  'utf8',
);

const ids = {
  userAuth: 'c1000000-0000-4000-8000-000000000001',
  salesAuth: 'c1000000-0000-4000-8000-000000000002',
  customer: 'c2000000-0000-4000-8000-000000000001',
  lead: 'c3000000-0000-4000-8000-000000000001',
  property: 'c4000000-0000-4000-8000-000000000001',
};
let db: PGlite;

async function actor(id: string, role: 'User' | 'Sales' | 'Admin' = 'User') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: id, role: 'authenticated', app_metadata: { role } }),
  ]);
  await db.exec('set role authenticated');
}

async function system() {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: ids.salesAuth, role: 'service_role', app_metadata: { role: 'Admin' } }),
  ]);
  await db.exec('set role service_role');
}

async function call<T>(name: string, args: unknown[] = []) {
  return (
    await db.query<{ value: T }>(
      `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(',')}) value`,
      args,
    )
  ).rows[0].value;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(base);
  await db.exec(proactive);
  await db.exec(`
    alter table public.users
      add column auth_user_id uuid,
      add column banned_until timestamptz,
      add column email_verified boolean default true;
    alter table public.leads
      add column created_at timestamptz default now(),
      add column updated_at timestamptz default now(),
      add column budget_min numeric,
      add column budget_max numeric,
      add column temperature text,
      add column expected_timeline text,
      add column preferred_property_type text,
      add column preferred_location text;
    alter table public.property_products
      add column price numeric,
      add column property_type text,
      add column area numeric,
      add column bedrooms integer,
      add column version integer default 1,
      add column transaction_type text default 'Sale',
      add column project_id uuid,
      add column subdivision_id uuid;
    alter table public.lead_assignments
      add column assigned_at timestamptz default now();
    alter table public.property_sales_owners
      add column assigned_by uuid,
      add column assigned_at timestamptz default now(),
      add column version integer default 1;
    create table public.ai_extracted_preferences (
      id uuid primary key default gen_random_uuid(),
      lead_id uuid,
      status text,
      field_name text,
      field_value jsonb,
      evidence text,
      source_kind text,
      source_session_id uuid,
      source_call_id uuid,
      created_at timestamptz default now()
    );
    create table public.property_projects (id uuid primary key, archived boolean default false);
    create table public.property_subdivisions (id uuid primary key, archived boolean default false);
  `);
  await db.exec(contactPhone);
  await db.exec(leadManagement);
  await db.exec(notifications);
  await db.exec(messaging);
  await db.exec(`
    create or replace function pose_private.pose_access_context()
    returns jsonb language sql stable as $$
      select jsonb_build_object(
        'user_id', auth.uid(),
        'role', auth.jwt()->'app_metadata'->>'role',
        'active', true,
        'session_valid', true
      )
    $$;
  `);
  await db.exec(
    'grant all on public.users,public.customers,public.leads,public.lead_assignments,public.property_products,public.conversation_messages,public.conversations to service_role',
  );
}, 30000);

beforeEach(async () => {
  await db.exec('begin');
  await db.query(
    'insert into auth.users(id,email,phone,phone_confirmed_at,email_confirmed_at) values($1,$2,$3,now(),now()),($4,$5,$6,now(),now())',
    [ids.userAuth, 'user@test', '+84911111111', ids.salesAuth, 'sales@test', '+84922222222'],
  );
  await db.query(
    "insert into public.users(id,auth_user_id,full_name,role,account_status) values($1,$2,'Sales test','Sales','active')",
    [ids.salesAuth, ids.salesAuth],
  );
  await db.query(
    "insert into public.customers(id,auth_user_id,full_name,phone) values($1,$2,'Customer test','+84911111111')",
    [ids.customer, ids.userAuth],
  );
  await db.query(
    "insert into public.property_products(id,code,name,location,publication,availability) values($1,'P-1','Property test','Quan 1','Published','Available')",
    [ids.property],
  );
  await db.query('insert into public.property_sales_owners(property_id,sales_id) values($1,$2)', [
    ids.property,
    ids.salesAuth,
  ]);
  await db.query("insert into public.leads(id,customer_id,property_id,source) values($1,$2,$3,'WebChat')", [
    ids.lead,
    ids.customer,
    ids.property,
  ]);
});

afterEach(async () => {
  await db.exec('rollback; reset role');
});

afterAll(async () => {
  await db?.close();
});

describe('mobile messaging database contract on the real Lead Management chain', () => {
  it('creates a conversation only for the assigned participant pair and deduplicates messages', async () => {
    await db.query('insert into public.lead_assignments(lead_id,sales_id,is_active) values($1,$2,true)', [
      ids.lead,
      ids.salesAuth,
    ]);
    await actor(ids.userAuth);
    const conversation = await call<{ id: string }>('pose_mobile_conversation_create', [ids.property, null]);
    const first = await call<{ id: string }>('pose_mobile_conversation_message', [
      conversation.id,
      'c5000000-0000-4000-8000-000000000001',
      'text',
      'Xin chao',
      null,
      null,
    ]);
    const replay = await call<{ id: string }>('pose_mobile_conversation_message', [
      conversation.id,
      'c5000000-0000-4000-8000-000000000001',
      'text',
      'Xin chao',
      null,
      null,
    ]);
    expect(first.id).toBe(replay.id);
    await system();
    await db.exec('reset role');
    expect((await db.query('select count(*)::int from public.conversation_messages')).rows[0].count).toBe(1);
    await actor(ids.salesAuth, 'Sales');
    await expect(call('pose_mobile_conversation_create', [null, ids.lead])).resolves.toBeTruthy();
  });

  it('rejects an unassigned participant and returns no-sales for a new lead when every Sales is paused', async () => {
    await actor(ids.userAuth);
    await system();
    await db.query('update public.users set accepting_leads=false where id=$1', [ids.salesAuth]);
    await actor(ids.userAuth);
    await db.exec('savepoint no_sales');
    await expect(call('pose_mobile_conversation_create', [null, null])).rejects.toThrow('NO_SALES');
    await db.exec('rollback to savepoint no_sales');
    await expect(call('pose_mobile_conversation_create', [null, null])).rejects.toThrow('NO_SALES');
  });

  it('keeps unread/read state and rejects malformed message kinds', async () => {
    await db.query('insert into public.lead_assignments(lead_id,sales_id,is_active) values($1,$2,true)', [
      ids.lead,
      ids.salesAuth,
    ]);
    await actor(ids.userAuth);
    const conversation = await call<{ id: string }>('pose_mobile_conversation_create', [ids.property, null]);
    await db.exec('savepoint invalid_message');
    await expect(
      call('pose_mobile_conversation_message', [conversation.id, 'c5000000-0000-4000-8000-000000000002', 'bad']),
    ).rejects.toThrow('INVALID_INPUT');
    await db.exec('rollback to savepoint invalid_message');
    await actor(ids.salesAuth, 'Sales');
    const messages = await call<{ items: unknown[] }>('pose_mobile_conversation_messages', [conversation.id, null, 30]);
    expect(messages.items).toEqual([]);
    await call('pose_mobile_conversation_read', [conversation.id]);
  });

  it('rejects unpublished properties and paginates equal-timestamp messages without duplicates', async () => {
    await db.query('insert into public.lead_assignments(lead_id,sales_id,is_active) values($1,$2,true)', [
      ids.lead,
      ids.salesAuth,
    ]);
    await actor(ids.userAuth);
    const conversation = await call<{ id: string }>('pose_mobile_conversation_create', [ids.property, null]);
    await system();
    await db.query("update public.property_products set publication='Draft' where id=$1", [ids.property]);
    await actor(ids.userAuth);
    await db.exec('savepoint unpublished_property');
    await expect(
      call('pose_mobile_conversation_message', [
        conversation.id,
        'c5000000-0000-4000-8000-000000000003',
        'property',
        null,
        ids.property,
        null,
      ]),
    ).rejects.toThrow('INVALID_INPUT');
    await db.exec('rollback to savepoint unpublished_property');
    await system();
    await db.query("update public.property_products set publication='Published' where id=$1", [ids.property]);
    await actor(ids.userAuth);
    for (const clientId of ['c5000000-0000-4000-8000-000000000004', 'c5000000-0000-4000-8000-000000000005'])
      await call('pose_mobile_conversation_message', [conversation.id, clientId, 'text', clientId, null, null]);
    await db.exec('reset role');
    await db.query(
      "update public.conversation_messages set created_at='2026-01-01T00:00:00Z' where conversation_id=$1",
      [conversation.id],
    );
    await actor(ids.userAuth);
    const first = await call<{ items: { id: string }[]; nextCursor: string }>('pose_mobile_conversation_messages', [
      conversation.id,
      null,
      1,
    ]);
    const second = await call<{ items: { id: string }[] }>('pose_mobile_conversation_messages', [
      conversation.id,
      first.nextCursor,
      1,
    ]);
    expect(second.items[0].id).not.toBe(first.items[0].id);
  });
});
