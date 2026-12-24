import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const sql = (path: string) =>
  readFileSync(new URL(`../../supabase/${path}`, import.meta.url), 'utf8').replaceAll('\r', '');
const guard = sql('appointment-management.sql').match(
  /create table if not exists pose_private\.appointment_calendars[\s\S]*?\n\);|create or replace function pose_private\.appointment_schedule_guard[\s\S]*?execute function pose_private\.appointment_schedule_guard\(\);/g,
)!;

const customer = randomUUID();
const stranger = randomUUID();
const sales = randomUUID();
const otherSales = randomUUID();
const property = randomUUID();
let db: PGlite;

async function actor(id: string, role = 'User') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: id, role: 'authenticated', app_metadata: { role } }),
  ]);
  await db.exec('set role authenticated');
}
async function call<T>(name: string, args: unknown[]) {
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
/** Vietnam local day and hour as UTC. */
function at(days: number, hour: number) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    new Date(Date.now() + days * 86_400_000),
  );
  return { day, iso: new Date(`${day}T${String(hour).padStart(2, '0')}:00:00+07:00`).toISOString() };
}
async function book(start: string, options: { sales?: string | null; status?: string; owner?: string } = {}) {
  await db.exec('reset role');
  const id = randomUUID();
  await db.query(
    `insert into public.appointments(id,customer_id,sales_id,property_id,appointment_time,ends_at,status,source)
     values($1,$2,$3,$4,$5::timestamptz,$5::timestamptz+interval '1 hour',$6,'AI')`,
    [
      id,
      options.owner ?? customer,
      options.sales === undefined ? sales : options.sales,
      property,
      start,
      options.status ?? 'SCHEDULED',
    ],
  );
  await db.exec('delete from public.notifications');
  await actor(customer);
  return id;
}
async function notices() {
  await db.exec('reset role');
  return (
    await db.query<{ user_id: string; title: string; body: string }>(
      'select user_id,title,body from public.notifications order by created_at',
    )
  ).rows;
}
type Slots = { date: string; slots: { start: string; end: string; available: boolean }[] };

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
    create table public.leads(id uuid primary key,customer_id uuid,property_id uuid,status text,temperature text,version integer,created_at timestamptz);
    create table public.lead_assignments(id uuid primary key,lead_id uuid,sales_id uuid,is_active boolean,assigned_at timestamptz);
    create table public.property_products(id uuid primary key,name text,location text);
    create table public.property_media(id uuid primary key,property_id uuid,media_type text,visibility text,visible boolean,removed boolean,sort_order integer);
    create table public.appointments(id uuid primary key,lead_id uuid,customer_id uuid,sales_id uuid,property_id uuid,appointment_time timestamptz,ends_at timestamptz,status text,notes text,cancel_reason text,version integer not null default 0,updated_at timestamptz,created_at timestamptz default now(),source text,idempotency_key text,payload_fingerprint text);
    create table public.appointment_events(id uuid primary key default gen_random_uuid(),appointment_id uuid,actor_id uuid,actor_role text,action text,reason text,before_data jsonb,after_data jsonb,created_at timestamptz default now());
    create table public.property_inquiries(id uuid primary key,user_id uuid,customer_id uuid,property_name text,source text);
    create table public.lead_tasks(id uuid primary key,lead_id uuid,kind text);
    create table public.consultation_activities(id uuid primary key,sales_id uuid,lead_id uuid,channel text,content text,occurred_at timestamptz);
    create function pose_private.pose_access_context() returns jsonb language sql stable as $$ select jsonb_build_object('role',auth.jwt()->'app_metadata'->>'role') $$;
    create function pose_private.require_account() returns uuid language sql stable as $$ select auth.uid() $$;
    create function pose_private.require_customer() returns uuid language plpgsql stable as $$ begin if auth.jwt()->'app_metadata'->>'role'<>'User' then raise exception 'CUSTOMER_REQUIRED' using errcode='42501'; end if; return auth.uid(); end $$;
    create function pose_private.lead_staff() returns text language sql stable as $$ select 'Sales' $$;
    create function pose_private.lead_directory() returns uuid language sql stable as $$ select null::uuid $$;
    grant usage on schema auth,pose_private to authenticated,service_role;
  `);
  await db.exec(sql('migrations/20261221090000_mobile_notifications.sql'));
  expect(guard).toHaveLength(2);
  await db.exec(guard.join('\n'));
  await db.exec(sql('migrations/20261224180000_customer_reschedule.sql'));
  await db.query('insert into auth.users(id) values($1),($2),($3),($4)', [customer, stranger, sales, otherSales]);
  await db.query(
    "insert into public.users values($1,$1,'Lan Anh','Sales','active'),($2,$2,'Bảo Ngọc','Sales','active')",
    [sales, otherSales],
  );
  await db.query("insert into public.customers values($1,$1,'Khách'),($2,$2,'Người khác')", [customer, stranger]);
  await db.query("insert into public.property_products values($1,'Căn hộ thử','Quận 1')", [property]);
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

describe('customer reschedule', () => {
  it('moves the visit, keeps the advisor and tells only the advisor', async () => {
    const from = at(2, 9).iso;
    const to = at(3, 14).iso;
    const id = await book(from, { status: 'CONFIRMED' });
    const item = await call<Record<string, string>>('pose_customer_appointment_reschedule', [id, to, from]);
    expect(new Date(item.starts_at).toISOString()).toBe(to);
    expect(new Date(item.ends_at).getTime() - new Date(item.starts_at).getTime()).toBe(3_600_000);
    expect(item).toMatchObject({ status: 'SCHEDULED', sales_name: 'Lan Anh' });
    const sent = await notices();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ user_id: sales, title: 'Khách hàng đã dời lịch hẹn' });
    expect(sent[0].body).toMatch(/^Căn hộ thử · 09:00 .* → 14:00 /);
    const events = await db.query<Record<string, unknown>>(
      'select actor_id,actor_role,action,before_data,after_data from public.appointment_events',
    );
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0]).toMatchObject({ actor_id: customer, actor_role: 'User', action: 'reschedule' });
    expect(events.rows[0].before_data).not.toHaveProperty('idempotency_key');
  });

  it('repeating the same request changes nothing twice', async () => {
    const from = at(2, 9).iso;
    const to = at(2, 11).iso;
    const id = await book(from);
    await call('pose_customer_appointment_reschedule', [id, to, from]);
    await call('pose_customer_appointment_reschedule', [id, to, from]);
    expect(await notices()).toHaveLength(1);
    const row = await db.query<{ version: number }>('select version from public.appointments where id=$1', [id]);
    expect(row.rows[0].version).toBe(1);
  });

  it('refuses when staff moved the visit in the meantime', async () => {
    const id = await book(at(2, 9).iso);
    const error = await refused(() => call('pose_customer_appointment_reschedule', [id, at(2, 11).iso, at(2, 8).iso]));
    expect(error?.message).toContain('APPOINTMENT_CHANGED');
  });

  it('refuses a busy hour and shows it as taken', async () => {
    const from = at(2, 9).iso;
    const busy = at(2, 11);
    const id = await book(from);
    await book(busy.iso, { owner: stranger });
    await book(at(2, 15).iso, { owner: stranger, sales: otherSales });
    await book(at(2, 16).iso, { owner: stranger, status: 'CANCELLED' });
    const error = await refused(() => call('pose_customer_appointment_reschedule', [id, busy.iso, from]));
    expect(error?.code).toBe('23P01');
    const result = await call<Slots>('pose_customer_appointment_slots', [id, busy.day]);
    expect(result.slots.map((slot) => slot.start)).toEqual(
      Array.from({ length: 10 }, (_, index) => at(2, index + 8).iso),
    );
    // 09:00 is the current time and 11:00 belongs to someone else.
    expect(result.slots.map((slot) => slot.available)).toEqual([
      true,
      false,
      true,
      false,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it('refuses times outside the bookable window', async () => {
    const from = at(2, 9).iso;
    const id = await book(from);
    const half = new Date(new Date(at(2, 10).iso).getTime() + 1_800_000).toISOString();
    for (const start of [at(2, 7).iso, at(2, 18).iso, at(31, 9).iso, half, new Date().toISOString()]) {
      const error = await refused(() => call('pose_customer_appointment_reschedule', [id, start, from]));
      expect(error?.message, start).toContain('TIME_WINDOW_INVALID');
    }
    expect(await refused(() => call('pose_customer_appointment_slots', [id, at(31, 9).day]))).toMatchObject({
      code: '22023',
    });
    expect(await refused(() => call('pose_customer_appointment_slots', [id, at(-1, 9).day]))).toMatchObject({
      code: '22023',
    });
  });

  it('refuses finished, cancelled and past visits', async () => {
    const past = await book(at(-1, 9).iso);
    const cancelled = await book(at(2, 9).iso, { status: 'CANCELLED' });
    const completed = await book(at(2, 9).iso, { status: 'COMPLETED' });
    for (const [id, from] of [
      [past, at(-1, 9).iso],
      [cancelled, at(2, 9).iso],
      [completed, at(2, 9).iso],
    ]) {
      const move = await refused(() => call('pose_customer_appointment_reschedule', [id, at(3, 9).iso, from]));
      const slots = await refused(() => call('pose_customer_appointment_slots', [id, at(3, 9).day]));
      expect(move?.message).toContain('NOT_RESCHEDULABLE');
      expect(slots?.message).toContain('NOT_RESCHEDULABLE');
    }
  });

  it("hides other people's visits, and staff or anonymous callers cannot use it", async () => {
    const from = at(2, 9).iso;
    const id = await book(from);
    await actor(stranger);
    expect(await refused(() => call('pose_customer_appointment_reschedule', [id, at(2, 11).iso, from]))).toMatchObject({
      code: 'P0002',
    });
    expect(await refused(() => call('pose_customer_appointment_slots', [id, at(2, 9).day]))).toMatchObject({
      code: 'P0002',
    });
    await actor(sales, 'Sales');
    expect(await refused(() => call('pose_customer_appointment_slots', [id, at(2, 9).day]))).toMatchObject({
      code: '42501',
    });
    await db.exec('reset role; set role anon');
    expect(await refused(() => call('pose_customer_appointment_slots', [id, at(2, 9).day]))).toMatchObject({
      code: '42501',
    });
  });

  it('works without an advisor, but not when the advisor has left', async () => {
    const from = at(2, 9).iso;
    const free = await book(from, { sales: null });
    await call('pose_customer_appointment_reschedule', [free, at(2, 11).iso, from]);
    expect(await notices()).toHaveLength(0);
    const id = await book(from);
    await db.exec('reset role');
    await db.query("update public.users set account_status='suspended' where id=$1", [sales]);
    await actor(customer);
    const error = await refused(() => call('pose_customer_appointment_reschedule', [id, at(2, 12).iso, from]));
    expect(error?.message).toContain('SALES_NOT_AVAILABLE');
  });

  it('a move by staff still tells the customer, and a moved visit is reminded again', async () => {
    const id = await book(at(2, 9).iso);
    await db.exec('reset role');
    await db.query('update public.appointments set appointment_time=$2,ends_at=null,version=version+1 where id=$1', [
      id,
      at(3, 9).iso,
    ]);
    expect(await notices()).toMatchObject([{ user_id: customer, title: 'Lịch hẹn đã được dời' }]);
    const before = (time: string) => new Date(new Date(time).getTime() - 7_200_000).toISOString();
    const remind = async (time: string) =>
      (await db.query<{ n: number }>('select pose_private.notification_reminders($1) n', [before(time)])).rows[0].n;
    expect(await remind(at(3, 9).iso)).toBe(2);
    expect(await remind(at(3, 9).iso)).toBe(0);
    await db.query('update public.appointments set appointment_time=$2 where id=$1', [id, at(4, 9).iso]);
    expect(await remind(at(4, 9).iso)).toBe(2);
  });
});
