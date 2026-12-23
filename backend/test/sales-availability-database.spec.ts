import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const files = [
  './fixtures/lead-behavior-schema.sql',
  '../../supabase/migrations/20261207090000_proactive_property_leads.sql',
  '../../supabase/migrations/20261211090000_proactive_leads_require_contact_phone.sql',
  '../../supabase/lead-management.sql',
  '../../supabase/migrations/20261221090000_mobile_notifications.sql',
  '../../supabase/migrations/20261221100000_mobile_messaging.sql',
  '../../supabase/migrations/20261223100000_mobile_notification_message_filter.sql',
] as const;
const sql = files.map((file) => readFileSync(new URL(file, import.meta.url), 'utf8'));
const ids = {
  sales: 'd1000000-0000-4000-8000-000000000001',
  paused: 'd1000000-0000-4000-8000-000000000002',
  customer: 'd2000000-0000-4000-8000-000000000001',
  lead: 'd3000000-0000-4000-8000-000000000001',
  property: 'd4000000-0000-4000-8000-000000000001',
};
let db: PGlite;

async function role(name: 'service_role' | 'authenticated', id = ids.sales, appRole = 'Admin') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: id, role: name, app_metadata: { role: appRole } }),
  ]);
  await db.exec(`set role ${name}`);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(sql[0]);
  await db.exec(sql[1]);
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
      alter column is_active set default true,
      add column assigned_at timestamptz default now();
    alter table public.property_sales_owners
      add column assigned_by uuid,
      add column assigned_at timestamptz default now(),
      add column version integer default 1;
    alter table public.property_inquiries add column created_at timestamptz default now();
    create table public.ai_extracted_preferences (
      id uuid primary key default gen_random_uuid(), lead_id uuid, status text,
      field_name text, field_value jsonb, evidence text, source_kind text,
      source_session_id uuid, source_call_id uuid, created_at timestamptz default now()
    );
    create table public.property_projects (id uuid primary key, archived boolean default false);
    create table public.property_subdivisions (id uuid primary key, archived boolean default false);
    create table public.sales_territories (sales_id uuid, district text, is_backup boolean default false);
  `);
  await db.exec(sql[2]);
  await db.exec(sql[3]);
  await db.exec(sql[4]);
  await db.exec(`
    create or replace function pose_private.m11_require_admin()
    returns uuid language sql stable security definer set search_path='' as $$ select auth.uid() $$;
  `);
  await db.exec(sql[5]);
  await db.exec(`
    create or replace function pose_private.pose_access_context()
    returns jsonb language sql stable as $$
      select jsonb_build_object('user_id', auth.uid(),
        'role', auth.jwt()->'app_metadata'->>'role',
        'active', true, 'session_valid', true)
    $$;
  `);
  await db.exec(
    'grant all on public.users,public.customers,public.leads,public.lead_assignments,public.property_sales_owners,public.property_products to service_role',
  );
  await db.exec('grant execute on function pose_private.sales_accepts_leads(uuid,timestamptz) to service_role');
  await db.exec('grant execute on function pose_private.lead_route(uuid) to service_role');
  await db.exec('grant execute on function pose_private.lead_sales_valid(uuid) to service_role');
  await db.exec('grant execute on function pose_private.lead_matches(uuid) to service_role');
  await db.exec('grant execute on function pose_private.lead_route_batch(integer) to service_role');
  await db.exec('grant execute on function pose_private.admin_sales_suggestion_facts(uuid,uuid) to service_role');
  await db.exec('grant all on pose_private.lead_routing_queue to service_role');
}, 30000);

beforeEach(async () => {
  await db.exec('begin');
  await db.query(
    "insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,'sales@test',now(),'{\"role\":\"Sales\"}'::jsonb),($2,'paused@test',now(),'{\"role\":\"Sales\"}'::jsonb),($3,'customer@test',now(),'{}'::jsonb)",
    [ids.sales, ids.paused, ids.customer],
  );
  await db.query(
    "insert into public.users(id,auth_user_id,full_name,role,account_status,accepting_leads) values($1,$1,'Available','Sales','active',true),($2,$2,'Paused','Sales','active',false)",
    [ids.sales, ids.paused],
  );
  await db.query(
    "insert into public.customers(id,auth_user_id,full_name,phone) values($1,$2,'Customer','+84933333333')",
    [ids.customer, ids.customer],
  );
  await db.query('insert into public.property_projects(id,archived) values($1,false)', [ids.property]);
  await db.query(
    "insert into public.property_products(id,code,name,location,publication,availability,price,property_type,transaction_type,project_id) values($1,'P-1','Property','Quan 1','Published','Available',100,'Apartment','Sale',$2)",
    [ids.property, ids.property],
  );
  await db.query('insert into public.property_sales_owners(property_id,sales_id) values($1,$2)', [
    ids.property,
    ids.paused,
  ]);
  await db.query(
    'insert into public.leads(id,customer_id,property_id,source,needs,budget_min,budget_max,preferred_property_type,preferred_location) values($1,$2,$3,\'WebChat\',\'{"property_types":{"value":["Apartment"]},"locations":{"value":["Quan 1"]}}\',0,1000,\'Apartment\',\'Quan 1\')',
    [ids.lead, ids.customer, ids.property],
  );
});

afterEach(async () => {
  await db.exec('rollback; reset role');
});
afterAll(async () => {
  await db?.close();
});

describe('Sales lead availability on the real routing chain', () => {
  it('skips paused owners, routes after resume, and never transfers an existing assignment', async () => {
    await role('service_role');
    expect(await db.query('select pose_private.sales_accepts_leads($1)', [ids.paused])).toMatchObject({
      rows: [{ sales_accepts_leads: false }],
    });
    await db.query('select pose_private.lead_route($1)', [ids.lead]);
    expect(
      (await db.query('select count(*)::int from public.lead_assignments where lead_id=$1 and is_active', [ids.lead]))
        .rows[0].count,
    ).toBe(0);
    await db.query('update public.users set accepting_leads=true where id=$1', [ids.paused]);
    await db.query('select pose_private.lead_route($1)', [ids.lead]);
    const assignment = await db.query<{ sales_id: string }>(
      'select sales_id from public.lead_assignments where lead_id=$1 and is_active',
      [ids.lead],
    );
    expect(assignment.rows[0].sales_id).toBe(ids.paused);
    await db.query('update public.users set accepting_leads=false where id=$1', [ids.paused]);
    await db.query('select pose_private.lead_route($1)', [ids.lead]);
    expect(
      (await db.query('select sales_id from public.lead_assignments where lead_id=$1 and is_active', [ids.lead]))
        .rows[0].sales_id,
    ).toBe(ids.paused);
  });

  it('accepts an expired pause, while explicit Admin assignment remains available', async () => {
    await role('service_role');
    await db.query(
      "update public.users set accepting_leads=false,leads_paused_until=now()-interval '1 minute' where id=$1",
      [ids.paused],
    );
    expect(await db.query('select pose_private.sales_accepts_leads($1)', [ids.paused])).toMatchObject({
      rows: [{ sales_accepts_leads: true }],
    });
    await db.query('select pose_private.lead_route($1)', [ids.lead]);
    expect(
      (await db.query('select sales_id from public.lead_assignments where lead_id=$1 and is_active', [ids.lead]))
        .rows[0].sales_id,
    ).toBe(ids.paused);
  });

  it('keeps every candidate visible to Admin facts and changes only the caller row', async () => {
    await role('service_role');
    await db.query('update public.users set accepting_leads=false where id=$1', [ids.paused]);
    const facts = await db.query<{ candidates: unknown[] }>(
      "select (pose_private.admin_sales_suggestion_facts($1,$2)->'candidates') candidates",
      [ids.lead, ids.property],
    );
    expect(facts.rows[0].candidates).toHaveLength(2);
    await db.query('update public.users set accepting_leads=true where id=$1', [ids.paused]);
    expect((await db.query('select accepting_leads from public.users where id=$1', [ids.sales])).rows[0]).toEqual({
      accepting_leads: true,
    });
  });

  it('keeps an unassigned lead queued until a paused owner becomes available', async () => {
    await role('service_role');
    await db.query('update public.users set accepting_leads=false where id in ($1,$2)', [ids.sales, ids.paused]);
    await db.exec('reset role');
    await db.query('insert into pose_private.lead_routing_queue(lead_id) values($1) on conflict do nothing', [
      ids.lead,
    ]);
    await role('service_role');
    await db.query('select pose_private.lead_route($1)', [ids.lead]);
    expect(
      (await db.query('select count(*)::int from public.lead_assignments where lead_id=$1 and is_active', [ids.lead]))
        .rows[0].count,
    ).toBe(0);
    await db.query('update public.users set accepting_leads=true where id=$1', [ids.paused]);
    await db.exec('reset role');
    await db.query(
      'insert into pose_private.lead_routing_queue(lead_id) values($1) on conflict(lead_id) do update set not_before=now()',
      [ids.lead],
    );
    await role('service_role');
    await db.query('select pose_private.lead_route($1)', [ids.lead]);
    expect(
      (await db.query('select count(*)::int from public.lead_assignments where lead_id=$1 and is_active', [ids.lead]))
        .rows[0].count,
    ).toBe(1);
  });
});
