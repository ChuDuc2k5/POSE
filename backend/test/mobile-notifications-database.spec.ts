import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261221090000_mobile_notifications.sql', import.meta.url),
  'utf8',
);
const ids = {
  user: 'b1000000-0000-4000-8000-000000000001',
  other: 'b1000000-0000-4000-8000-000000000002',
  sales: 'b1000000-0000-4000-8000-000000000003',
  admin: 'b1000000-0000-4000-8000-000000000004',
  customer: 'b2000000-0000-4000-8000-000000000001',
  otherCustomer: 'b2000000-0000-4000-8000-000000000002',
  lead: 'b3000000-0000-4000-8000-000000000001',
  property: 'b4000000-0000-4000-8000-000000000001',
  appointment: 'b5000000-0000-4000-8000-000000000001',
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
    JSON.stringify({ sub: ids.admin, role: 'service_role', app_metadata: { role: 'Admin' } }),
  ]);
  await db.exec('set role service_role');
}
async function call(name: string, args: unknown[] = []) {
  return (
    await db.query<{ data: unknown }>(`select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) data`, args)
  ).rows[0].data;
}
async function count(kind?: string) {
  await system();
  const result = await db.query<{ count: string }>(
    'select count(*)::text count from public.notifications' + (kind ? ' where kind=$1' : ''),
    kind ? [kind] : [],
  );
  return Number(result.rows[0].count);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema pose_private;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt()->>'role','anon') $$;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create table public.users(id uuid primary key,auth_user_id uuid,full_name text,role text,account_status text);
    create table public.customers(id uuid primary key,auth_user_id uuid,full_name text);
    create table public.leads(id uuid primary key,customer_id uuid,property_id uuid,status text default 'NEW',temperature text,version integer default 0,created_at timestamptz default now());
    create table public.lead_assignments(id uuid primary key default gen_random_uuid(),lead_id uuid,sales_id uuid,is_active boolean default true,assigned_at timestamptz default now());
    create table public.property_products(id uuid primary key,name text,location text);
    create table public.property_media(id uuid primary key default gen_random_uuid(),property_id uuid,media_type text,visibility text,visible boolean default true,removed boolean default false,sort_order integer default 0);
    create table public.appointments(id uuid primary key default gen_random_uuid(),lead_id uuid,customer_id uuid,sales_id uuid,property_id uuid,appointment_time timestamptz,ends_at timestamptz,status text,notes text,cancel_reason text,version integer default 0,updated_at timestamptz default now(),created_at timestamptz default now(),source text);
    create table public.appointment_events(id uuid primary key default gen_random_uuid(),appointment_id uuid,actor_id uuid,actor_role text check(actor_role in ('Admin','Sales')),action text,reason text,before_data jsonb,after_data jsonb,created_at timestamptz default now());
    create table public.property_inquiries(id uuid primary key default gen_random_uuid(),user_id uuid,customer_id uuid,property_name text,source text,created_at timestamptz default now());
    create table public.lead_tasks(id uuid primary key default gen_random_uuid(),lead_id uuid,kind text,summary text,source text,idempotency_key text,created_at timestamptz default now());
    create table public.consultation_activities(id uuid primary key default gen_random_uuid(),sales_id uuid,lead_id uuid,channel text,content text,occurred_at timestamptz default now());
    create or replace function pose_private.pose_access_context() returns jsonb language sql stable as $$ select jsonb_build_object('user_id',auth.uid(),'role',auth.jwt()->'app_metadata'->>'role','active',true,'session_valid',true) $$;
    create or replace function pose_private.require_account() returns uuid language sql stable as $$ select auth.uid() $$;
    create or replace function pose_private.require_customer() returns uuid language plpgsql stable as $$ begin if auth.jwt()->'app_metadata'->>'role'<>'User' then raise exception 'CUSTOMER_REQUIRED' using errcode='42501'; end if; return auth.uid(); end $$;
    create or replace function pose_private.lead_staff() returns text language sql stable as $$ select auth.jwt()->'app_metadata'->>'role' $$;
    create or replace function pose_private.lead_directory() returns uuid language sql stable as $$ select id from public.users where auth_user_id=auth.uid() $$;
    grant usage on schema auth,pose_private to authenticated,service_role;
    grant select,insert,update,delete on all tables in schema public to authenticated,service_role;
  `);
  await db.exec(migration);
  await db.exec(
    'grant all on public.notifications,public.notification_devices,public.appointment_events,public.appointments,public.lead_assignments,public.leads,public.lead_tasks,public.property_inquiries to service_role',
  );
  await db.query(
    'insert into auth.users(id,email,email_confirmed_at) values($1,$2,now()),($3,$4,now()),($5,$6,now()),($7,$8,now())',
    [ids.user, 'user@test', ids.other, 'other@test', ids.sales, 'sales@test', ids.admin, 'admin@test'],
  );
  await db.query(
    'insert into public.users(id,auth_user_id,full_name,role,account_status) values($1,$1,$2,$3,$4),($5,$5,$6,$7,$8),($9,$9,$10,$11,$12),($13,$13,$14,$15,$16)',
    [
      ids.user,
      'User',
      'User',
      'active',
      ids.other,
      'Other',
      'User',
      'active',
      ids.sales,
      'Sales',
      'Sales',
      'active',
      ids.admin,
      'Admin',
      'Admin',
      'active',
    ],
  );
  await db.query('insert into public.customers(id,auth_user_id,full_name) values($1,$2,$3),($4,$5,$6)', [
    ids.customer,
    ids.user,
    'Customer',
    ids.otherCustomer,
    ids.other,
    'Other customer',
  ]);
  await db.query('insert into public.property_products(id,name,location) values($1,$2,$3)', [
    ids.property,
    'Căn hộ thử nghiệm',
    'Quận 1',
  ]);
  await db.query('insert into public.leads(id,customer_id,property_id,created_at) values($1,$2,$3,now())', [
    ids.lead,
    ids.customer,
    ids.property,
  ]);
  await db.query('insert into public.lead_assignments(id,lead_id,sales_id) values($1,$2,$3)', [
    randomUUID(),
    ids.lead,
    ids.sales,
  ]);
});
beforeEach(async () => {
  await db.exec('begin');
});
afterEach(async () => {
  await db.exec('rollback; reset role');
});
afterAll(async () => {
  await db?.close();
});

describe('mobile notification database contract', () => {
  it('creates assignment and hot lead notifications exactly once', async () => {
    expect(await count('lead')).toBe(1);
    await actor(ids.sales, 'Sales');
    await db.query('update public.lead_assignments set is_active=true where lead_id=$1', [ids.lead]);
    await db.query('update public.leads set temperature=$1,version=version+1 where id=$2', ['HOT', ids.lead]);
    await db.query('update public.leads set temperature=$1,version=version+1 where id=$2', ['HOT', ids.lead]);
    expect(await count('lead')).toBe(2);
  });
  it('notifies appointment recipients and respects cancellation actor', async () => {
    await actor(ids.user, 'User');
    await db.query(
      "insert into public.appointments(id,lead_id,customer_id,sales_id,property_id,appointment_time,status,source) values($1,$2,$3,$4,$5,now()+interval '3 hours','SCHEDULED','AI')",
      [ids.appointment, ids.lead, ids.customer, ids.sales, ids.property],
    );
    await db.query("update public.appointments set status='CONFIRMED',version=version+1 where id=$1", [
      ids.appointment,
    ]);
    await db.query(
      "update public.appointments set appointment_time=appointment_time+interval '30 minutes',version=version+1 where id=$1",
      [ids.appointment],
    );
    await call('pose_customer_appointment_cancel', [ids.appointment, 'Không thể tham dự']);
    await system();
    const rescheduled = await db.query<{ count: string }>(
      'select count(*)::text count from public.notifications where dedupe_key like $1',
      [`appointment-user-rescheduled:${ids.appointment}%`],
    );
    expect(rescheduled.rows[0].count).toBe('1');
    const rows = await db.query<{ title: string }>('select title from public.notifications order by created_at,id');
    expect(rows.rows.map((row) => row.title)).toContain('Khách hàng đã huỷ lịch hẹn');
    expect(rows.rows.map((row) => row.title)).not.toContain('Lịch hẹn đã được huỷ');
  });
  it('staff cancellation notifies only the customer', async () => {
    await system();
    const appointment = randomUUID();
    await db.query(
      "insert into public.appointments(id,lead_id,customer_id,sales_id,property_id,appointment_time,status,source) values($1,$2,$3,$4,$5,now()+interval '3 hours','SCHEDULED','Staff')",
      [appointment, ids.lead, ids.customer, ids.sales, ids.property],
    );
    await db.query("update public.appointments set status='CANCELLED',version=version+1 where id=$1", [appointment]);
    const rows = await db.query<{ user_id: string }>(
      'select user_id from public.notifications where dedupe_key like $1',
      [`appointment-user-cancelled:${appointment}%`],
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0].user_id).toBe(ids.user);
  });
  it('reminders are recipient-specific and idempotent', async () => {
    await system();
    await db.query(
      "insert into public.appointments(lead_id,customer_id,sales_id,property_id,appointment_time,status,source) values($1,$2,$3,$4,now()+interval '2 hours','SCHEDULED','AI')",
      [ids.lead, ids.customer, ids.sales, ids.property],
    );
    await call('pose_system_notification_tick', [new Date(Date.now()).toISOString()]);
    await call('pose_system_notification_tick', [new Date(Date.now()).toISOString()]);
    await system();
    const reminders = await db.query<{ count: string }>(
      "select count(*)::text count from public.notifications where dedupe_key like 'appointment-reminder:%'",
    );
    expect(Number(reminders.rows[0].count)).toBe(2);
    const nullRecipients = await db.query<{ count: string }>(
      "select count(*)::text count from public.notifications where dedupe_key like 'appointment-reminder:%' and user_id is null",
    );
    expect(nullRecipients.rows[0].count).toBe('0');
  });
  it('cursor pages identical timestamps without duplicates', async () => {
    await system();
    const created = new Date('2026-12-21T00:00:00Z');
    for (let i = 0; i < 45; i++)
      await db.query(
        "insert into public.notifications(user_id,kind,title,body,dedupe_key,created_at) values($1,'system',$2,'body',$3,$4)",
        [ids.user, `n${i}`, `cursor-${i}`, created],
      );
    await actor(ids.user, 'User');
    const seen = new Set<string>();
    let cursor: string | null = null;
    for (let page = 0; page < 4; page++) {
      const data = (await call('pose_mobile_notifications', [null, cursor, 15])) as {
        items: { id: string }[];
        nextCursor: string | null;
      };
      for (const item of data.items) seen.add(item.id);
      cursor = data.nextCursor;
      if (!cursor) break;
    }
    expect(seen.size).toBe(45);
  });
  it('customer isolation and appointment ownership are enforced', async () => {
    await actor(ids.other, 'User');
    await db.exec('savepoint isolation');
    await expect(call('pose_customer_appointment_detail', [ids.appointment])).rejects.toMatchObject({ code: 'P0002' });
    await db.exec('rollback to savepoint isolation');
    await expect(call('pose_mobile_notifications', [null, 'bad-cursor', 20])).rejects.toMatchObject({ code: '22023' });
  });
});
