import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const sql = (name: string) =>
  readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8').replaceAll('\r', '');
const customer = randomUUID();
const stranger = randomUUID();
const sales = randomUUID();
const admin = randomUUID();
const property = randomUUID();
const hidden = randomUUID();
let db: PGlite;

async function actor(id: string, role = 'User', session = 'authenticated') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: id, role: session, app_metadata: { role } }),
  ]);
  await db.exec(`set role ${session}`);
}
async function call<T = Record<string, unknown>>(name: string, args: unknown[]) {
  const holes = args.map((_, index) => `$${index + 1}`).join(',');
  return (await db.query<{ data: T }>(`select public.${name}(${holes}) data`, args)).rows[0].data;
}
/** Runs one statement expected to fail without ending the test's transaction. */
async function refused(run: () => Promise<unknown>) {
  await db.exec('savepoint refused');
  const error = await run().then(
    () => null,
    (reason: { message: string; code: string }) => reason,
  );
  await db.exec('rollback to savepoint refused');
  return error;
}
async function rows<T = Record<string, unknown>>(query: string, args: unknown[] = []) {
  await db.exec('reset role');
  return (await db.query<T>(query, args)).rows;
}
async function visit(status: string, advisor: string | null = sales) {
  await db.exec('reset role');
  const id = randomUUID();
  await db.query(
    `insert into public.appointments(id,customer_id,sales_id,property_id,appointment_time,status)
     values($1,$2,$3,$4,now()+interval '1 day',$5)`,
    [id, customer, advisor, property, status],
  );
  await db.exec('delete from public.notifications');
  return id;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema pose_private;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt()->>'role','anon') $$;
    create table auth.users(id uuid primary key);
    create table public.users(id uuid primary key,auth_user_id uuid,full_name text,role text,account_status text,contact_phone text not null default '');
    create table public.customers(id uuid primary key,auth_user_id uuid,full_name text);
    create table public.leads(id uuid primary key,customer_id uuid,property_id uuid,status text,temperature text,version integer,created_at timestamptz);
    create table public.lead_assignments(id uuid primary key,lead_id uuid,sales_id uuid,is_active boolean,assigned_at timestamptz);
    create table public.property_products(id uuid primary key,code text,name text,location text);
    create table public.property_media(id uuid primary key,property_id uuid,media_type text,visibility text,visible boolean,removed boolean,sort_order integer);
    create table public.appointments(id uuid primary key,lead_id uuid,customer_id uuid,sales_id uuid,property_id uuid,appointment_time timestamptz,ends_at timestamptz,status text,notes text,cancel_reason text,version integer not null default 0,updated_at timestamptz,created_at timestamptz default now());
    create table public.property_inquiries(id uuid primary key,user_id uuid,customer_id uuid,property_name text,source text);
    create table public.lead_tasks(id uuid primary key,lead_id uuid,kind text);
    create table public.consultation_activities(id uuid primary key,sales_id uuid,lead_id uuid,channel text,content text,occurred_at timestamptz);
    create function pose_private.pose_access_context() returns jsonb language sql stable as $$ select jsonb_build_object('role',auth.jwt()->'app_metadata'->>'role') $$;
    create function pose_private.require_account() returns uuid language sql stable as $$ select auth.uid() $$;
    create function pose_private.require_customer() returns uuid language plpgsql stable as $$ begin if auth.jwt()->'app_metadata'->>'role'<>'User' then raise exception 'CUSTOMER_REQUIRED' using errcode='42501'; end if; return auth.uid(); end $$;
    create function pose_private.catalog_admin() returns boolean language sql stable as $$ select auth.jwt()->'app_metadata'->>'role'='Admin' $$;
    create function pose_private.lead_staff() returns text language sql stable as $$ select 'Sales' $$;
    create function pose_private.lead_directory() returns uuid language sql stable as $$ select null::uuid $$;
    create function pose_private.erase_customer_account(p_user uuid) returns jsonb language sql as $$ select '{"avatars":[]}'::jsonb $$;
    grant usage on schema auth,pose_private to authenticated,service_role;
  `);
  await db.exec(sql('20261221090000_mobile_notifications.sql'));
  await db.query('insert into auth.users(id) values($1),($2),($3),($4)', [customer, stranger, sales, admin]);
  await db.query("insert into public.users values($1,$1,'Lan Anh','Sales','active','0901234567')", [sales]);
  await db.query("insert into public.customers values($1,$1,'Khách'),($2,$2,'Người khác')", [customer, stranger]);
  await db.query(
    "insert into public.property_products values($1,'P-1','Căn hộ thử','Quận 1'),($2,'P-2','Tin ẩn','Quận 2')",
    [property, hidden],
  );
  await db.exec(
    `create view public.property_public_catalog as select id from public.property_products where code<>'P-2'`,
  );
  await db.exec(sql('20261224210000_customer_feedback.sql'));
  // The migration must be safe to run again.
  await db.exec(sql('20261224210000_customer_feedback.sql'));
  await db.exec(`alter table public.appointments add column source text;
    create table public.appointment_events(appointment_id uuid,actor_role text,before_data jsonb,after_data jsonb)`);
  await db.exec(sql('20261225120000_customer_appointment_note.sql'));
});
beforeEach(async () => {
  await db.exec('begin');
  await actor(customer);
});
afterEach(async () => {
  await db.exec('rollback; reset role');
});
afterAll(async () => {
  await db?.close();
});

describe('listing reports', () => {
  it('keeps one open report per customer and listing', async () => {
    const first = await call('pose_report_property', [property, 'Sold', '']);
    const second = await call('pose_report_property', [property, 'WrongPrice', '  Giá khác  ']);
    expect(second).toEqual(first);
    await actor(stranger);
    await call('pose_report_property', [property, 'Sold', '']);
    expect(await rows('select reason,note from public.property_reports where user_id=$1', [customer])).toEqual([
      { reason: 'WrongPrice', note: 'Giá khác' },
    ]);
    expect(await rows('select 1 from public.property_reports')).toHaveLength(2);
  });

  it('refuses hidden listings, bad reasons and an unexplained "other"', async () => {
    expect(await refused(() => call('pose_report_property', [hidden, 'Sold', '']))).toMatchObject({ code: 'P0002' });
    for (const args of [
      [property, 'Bad', ''],
      [property, 'Other', 'x'],
      [property, 'Sold', 'x'.repeat(501)],
    ])
      expect(await refused(() => call('pose_report_property', args))).toMatchObject({ code: '22023' });
    await actor(sales, 'Sales');
    expect(await refused(() => call('pose_report_property', [property, 'Sold', '']))).toMatchObject({ code: '42501' });
  });

  it('limits a customer to ten new reports a day', async () => {
    await db.exec('reset role');
    for (let index = 0; index < 10; index++) {
      const id = randomUUID();
      await db.query("insert into public.property_products values($1,$2,'Căn','Quận 1')", [id, `X-${index}`]);
      await db.query("insert into public.property_reports(property_id,user_id,reason) values($1,$2,'Sold')", [
        id,
        customer,
      ]);
    }
    await actor(customer);
    expect(await refused(() => call('pose_report_property', [property, 'Sold', '']))).toMatchObject({ code: '53300' });
  });

  it('shows reports to an admin, who closes them once', async () => {
    const { id } = await call<{ id: string }>('pose_report_property', [property, 'Sold', 'Đã bán']);
    expect(await refused(() => call('pose_admin_feedback', ['reports', 1, false]))).toMatchObject({ code: '42501' });
    expect(await refused(() => call('pose_resolve_property_report', [id]))).toMatchObject({ code: '42501' });
    await actor(admin, 'Admin');
    const list = await call<{ items: unknown[] }>('pose_admin_feedback', ['reports', 1, true]);
    expect(list).toMatchObject({ total: 1, open: 1 });
    expect(list.items[0]).toMatchObject({ id, property_code: 'P-1', customer_name: 'Khách', reason: 'Sold' });
    await call('pose_resolve_property_report', [id]);
    await call('pose_resolve_property_report', [id]);
    expect(await call('pose_admin_feedback', ['reports', 1, true])).toMatchObject({ total: 0, open: 0, items: [] });
    expect(await call('pose_admin_feedback', ['reports', 1, false])).toMatchObject({ total: 1 });
    expect(await refused(() => call('pose_resolve_property_report', [randomUUID()]))).toMatchObject({ code: 'P0002' });
    await actor(customer);
    await call('pose_report_property', [property, 'Sold', '']);
    expect(await rows('select 1 from public.property_reports')).toHaveLength(2);
  });
});

describe('viewing reviews', () => {
  it('saves and replaces the review of a completed visit', async () => {
    const id = await visit('COMPLETED');
    await actor(customer);
    expect(await call('pose_customer_appointment_detail', [id])).toMatchObject({ review: null });
    await call('pose_review_appointment', [id, 3, 'Ổn']);
    expect(await call('pose_review_appointment', [id, 5, ' Rất tốt '])).toMatchObject({
      id,
      review: { rating: 5, comment: 'Rất tốt' },
    });
    await actor(admin, 'Admin');
    const list = await call<{ items: unknown[] }>('pose_admin_feedback', ['reviews', 1, false]);
    expect(list).toMatchObject({ total: 1, average: 5 });
    expect(list.items[0]).toMatchObject({ id, rating: 5, sales_name: 'Lan Anh', customer_name: 'Khách' });
  });

  it('refuses open visits, other customers and bad ratings', async () => {
    const open = await visit('CONFIRMED');
    const done = await visit('COMPLETED');
    await actor(customer);
    expect((await refused(() => call('pose_review_appointment', [open, 5, ''])))?.message).toBe('NOT_REVIEWABLE');
    for (const rating of [0, 6, null])
      expect(await refused(() => call('pose_review_appointment', [done, rating, '']))).toMatchObject({ code: '22023' });
    await actor(stranger);
    expect(await refused(() => call('pose_review_appointment', [done, 5, '']))).toMatchObject({ code: 'P0002' });
  });

  it('invites the customer once when the visit is closed', async () => {
    const id = await visit('CONFIRMED');
    await db.query("update public.appointments set status='COMPLETED' where id=$1", [id]);
    await db.query("update public.appointments set notes='x' where id=$1", [id]);
    const sent = await rows<{ user_id: string; data: unknown }>(
      "select user_id,data from public.notifications where dedupe_key like 'appointment-user-review:%'",
    );
    expect(sent).toEqual([{ user_id: customer, data: { screen: 'appointment', id } }]);
  });
});

describe('advisor phone and privacy', () => {
  it('shows the customer their own booking note, never what staff wrote', async () => {
    const note = async (id: string) => {
      await actor(customer);
      return (await call<{ notes: string | null }>('pose_customer_appointment_detail', [id])).notes;
    };
    const write = (id: string, source: string, notes: string | null) =>
      db.query('update public.appointments set source=$2,notes=$3 where id=$1', [id, source, notes]);
    const id = await visit('SCHEDULED');
    expect(await note(id)).toBeNull();
    await db.exec('reset role');
    await write(id, 'AI', 'SĐT chưa xác minh: +84901234567\nTôi đi cùng gia đình');
    expect(await note(id)).toBe('Tôi đi cùng gia đình');
    await db.exec('reset role');
    await write(id, 'AI', 'SĐT chưa xác minh: +84901234567');
    expect(await note(id)).toBeNull();
    await db.exec('reset role');
    await write(id, 'Sales', 'Khách khó tính');
    expect(await note(id)).toBeNull();
    await db.exec('reset role');
    await write(id, 'AI', 'Khách khó tính');
    await db.query("insert into public.appointment_events values($1,'Sales',$2,$3)", [
      id,
      { notes: 'Tôi đi cùng gia đình' },
      { notes: 'Khách khó tính' },
    ]);
    expect(await note(id)).toBeNull();
  });

  it('shows the number only while the visit is open', async () => {
    const phone = async (id: string) => {
      await actor(customer);
      return (await call<{ sales_phone: string | null }>('pose_customer_appointment_detail', [id])).sales_phone;
    };
    expect(await phone(await visit('SCHEDULED'))).toBe('0901234567');
    expect(await phone(await visit('CONFIRMED'))).toBe('0901234567');
    expect(await phone(await visit('COMPLETED'))).toBeNull();
    expect(await phone(await visit('CANCELLED'))).toBeNull();
    expect(await phone(await visit('SCHEDULED', null))).toBeNull();
    const id = await visit('SCHEDULED');
    await db.query("update public.users set contact_phone=' ' where id=$1", [sales]);
    expect(await phone(id)).toBeNull();
    await rows("update public.users set contact_phone='0901234567',account_status='locked' where id=$1", [sales]);
    expect(await phone(id)).toBeNull();
  });

  it('keeps the tables closed and forgets a deleted customer', async () => {
    const id = await visit('COMPLETED');
    await actor(customer);
    await call('pose_report_property', [property, 'Sold', 'Bí mật']);
    await call('pose_review_appointment', [id, 4, 'Bí mật']);
    for (const table of ['property_reports', 'appointment_reviews'])
      expect(await refused(() => db.query(`select 1 from public.${table}`))).toMatchObject({ code: '42501' });
    expect(await refused(() => call('pose_system_erase_customer_account', [customer]))).toMatchObject({
      code: '42501',
    });
    await actor(customer, 'User', 'service_role');
    expect(await call('pose_system_erase_customer_account', [customer])).toEqual({ avatars: [] });
    expect(await rows('select 1 from public.property_reports')).toHaveLength(0);
    expect(await rows('select user_id,rating,comment from public.appointment_reviews')).toEqual([
      { user_id: null, rating: 4, comment: '' },
    ]);
  });
});
