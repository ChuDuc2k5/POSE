import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const fixture = readFileSync(new URL('./fixtures/lead-behavior-schema.sql', import.meta.url), 'utf8');
const migration = readFileSync(
  new URL('../../supabase/migrations/20261207090000_proactive_property_leads.sql', import.meta.url),
  'utf8',
);
const contactPhoneMigration = readFileSync(
  new URL('../../supabase/migrations/20261211090000_proactive_leads_require_contact_phone.sql', import.meta.url),
  'utf8',
);
const user = '1b000000-0000-4000-8000-000000000001';
const sales = '1b000000-0000-4000-8000-000000000002';
const first = '1c000000-0000-4000-8000-000000000001';
const second = '1c000000-0000-4000-8000-000000000002';
const session = '1d000000-0000-4000-8000-000000000001';
const phone = '+84912345678';
let db: PGlite;

async function claim(role: 'authenticated' | 'service_role', id = user) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role, sub: id })]);
  await db.exec(`set role ${role}`);
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const result = await db.query<{ value: T }>(
    `select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) value`,
    args,
  );
  return result.rows[0].value;
}

async function evaluate() {
  await claim('service_role');
  const result = await rpc<{ processed: number; failed: number }>('pose_system_evaluate_lead_behavior');
  expect(result.failed).toBe(0);
  await db.exec('reset role');
}

async function enable() {
  await claim('authenticated');
  await rpc('pose_lead_behavior_preference', [true]);
  await db.exec('reset role');
  await db.exec("update pose_private.lead_behavior_permissions set enabled_at=now()-interval '10 days'");
}

async function historicalView(property: string) {
  await db.query(
    "insert into pose_private.lead_behavior_signals values($1,$2,'view',((now()-interval '2 days') at time zone 'Asia/Ho_Chi_Minh')::date,now()-interval '2 days',null)",
    [user, property],
  );
}

async function leads() {
  return (
    await db.query<{
      id: string;
      property_id: string;
      behavior_score: number;
      lead_score: number | null;
      status: string;
    }>('select id,property_id,behavior_score,lead_score,status from public.leads order by property_id')
  ).rows;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(fixture);
  await db.exec(migration);
  await db.exec(contactPhoneMigration);
}, 30000);
beforeEach(async () => {
  await db.exec('begin');
  await db.query(
    "insert into auth.users(id,email,phone,phone_confirmed_at,email_confirmed_at) values($1,'client@example.test',$2,now(),now())",
    [user, phone],
  );
  await db.query("insert into public.account_profiles values($1,'Khách test',$2)", [user, phone]);
  await db.query("insert into public.users values($1,'Sales test','Sales','active')", [sales]);
  await db.query(
    "insert into public.property_products values($1,'X','Căn X','Quận 1','Published','Available'),($2,'Y','Căn Y','Quận 1','Published','Available')",
    [first, second],
  );
  await db.query('insert into public.ai_chat_sessions(id,user_id) values($1,$2)', [session, user]);
});
afterEach(async () => {
  await db.exec('rollback; reset role');
});
afterAll(async () => {
  await db?.close();
});

describe('Proactive property leads on PostgreSQL', () => {
  it('tracks a new account without a customer, caps web behavior at 50, and adds only one chat signal', async () => {
    await enable();
    await historicalView(first);
    await claim('authenticated');
    expect(await rpc('pose_record_property_view', [first])).toMatchObject({ recorded: true });
    expect(await rpc('pose_record_property_view', [first])).toMatchObject({ recorded: false });
    await db.exec('reset role');
    await db.query('insert into public.customer_property_favorites values($1,$2)', [user, first]);
    const observed = await db.query<{ value: { score: number } }>(
      'select pose_private.lead_behavior_score($1,$2,clock_timestamp()) value',
      [user, first],
    );
    expect(observed.rows[0].value.score).toBe(50);
    await evaluate();
    expect(await leads()).toHaveLength(0);
    await claim('service_role');
    expect(await rpc('pose_system_record_lead_chat', [session, user, first, 'chat_price'])).toBe(true);
    expect(await rpc('pose_system_record_lead_chat', [session, user, first, 'chat_price'])).toBe(false);
    await evaluate();
    const [lead] = await leads();
    expect(lead).toMatchObject({ property_id: first, behavior_score: 70, lead_score: null, status: 'NEW' });
    expect((await db.query('select lead_id from public.ai_chat_sessions where id=$1', [session])).rows).toEqual([
      { lead_id: lead.id },
    ]);
  });

  it('links a booking to a lead even when the contact number is unverified', async () => {
    await enable();
    await db.query('update auth.users set phone_confirmed_at=null where id=$1', [user]);
    await claim('authenticated');
    const start = new Date(Date.now() + 3 * 86400000);
    start.setUTCHours(5, 0, 0, 0);
    const args = [first, start.toISOString(), null, sales, null, session, randomUUID(), phone];
    const booked = await rpc<{ appointment_id: string }>('pose_ai_create_appointment', args);
    expect(await rpc('pose_ai_create_appointment', args)).toMatchObject({
      appointment_id: booked.appointment_id,
      replayed: true,
    });
    await db.exec('reset role');
    const saved = () => db.query('select lead_id,status from public.appointments where id=$1', [booked.appointment_id]);
    expect((await saved()).rows).toEqual([{ lead_id: null, status: 'SCHEDULED' }]);
    await claim('authenticated', sales);
    const visible = await db.query<{ visible: boolean }>('select pose_private.appointment_visible($1) visible', [
      booked.appointment_id,
    ]);
    expect(visible.rows[0].visible).toBe(true);
    await evaluate();
    const [lead] = await leads();
    expect(lead).toMatchObject({ property_id: first, behavior_score: 60, status: 'NEW' });
    expect((await saved()).rows).toEqual([{ lead_id: lead.id, status: 'SCHEDULED' }]);
    expect(
      (await db.query('select phone_verified_at from public.customers where auth_user_id=$1', [user])).rows,
    ).toEqual([{ phone_verified_at: null }]);
    expect((await db.query('select source,lead_id from public.property_inquiries')).rows).toEqual([
      { source: 'AIBooking', lead_id: lead.id },
    ]);
  });

  it('creates one lead from browsing and chat with a saved phone and no verification timestamps', async () => {
    await enable();
    await db.query('update auth.users set phone=null,phone_confirmed_at=null,email_confirmed_at=null where id=$1', [
      user,
    ]);
    await claim('authenticated');
    expect(await rpc('pose_record_property_view', [first])).toMatchObject({ recorded: true });
    await db.exec('reset role');
    await db.query('insert into public.customer_property_favorites values($1,$2)', [user, first]);
    await claim('service_role');
    expect(await rpc('pose_system_record_lead_chat', [session, user, first, 'chat_price'])).toBe(true);
    await evaluate();
    expect(await leads()).toHaveLength(0);
    await claim('service_role');
    expect(await rpc('pose_system_record_lead_chat', [session, user, first, 'chat_detail'])).toBe(true);
    await evaluate();
    await evaluate();
    expect(await leads()).toMatchObject([{ property_id: first, behavior_score: 60, status: 'NEW' }]);
    expect(
      (await db.query('select phone,phone_verified_at from public.customers where auth_user_id=$1', [user])).rows,
    ).toEqual([{ phone, phone_verified_at: null }]);
  });

  it('does not create a lead without a saved number or take a number owned by another customer', async () => {
    await enable();
    await db.query("update public.account_profiles set contact_phone='' where user_id=$1", [user]);
    await claim('authenticated');
    await rpc('pose_record_property_view', [first]);
    await db.exec('reset role');
    await db.query('insert into public.customer_property_favorites values($1,$2)', [user, first]);
    await claim('service_role');
    await rpc('pose_system_record_lead_chat', [session, user, first, 'chat_price']);
    await rpc('pose_system_record_lead_chat', [session, user, first, 'chat_detail']);
    await db.exec('reset role');
    await db.query("insert into public.customers(full_name,phone) values('Existing customer','0912345678')");
    await evaluate();
    expect(await leads()).toHaveLength(0);
    expect((await db.query('select id from public.customers where auth_user_id=$1', [user])).rows).toEqual([]);
    await db.query('update public.account_profiles set contact_phone=$2 where user_id=$1', [user, phone]);
    await db.query('update pose_private.lead_behavior_queue set run_after=clock_timestamp()');
    await evaluate();
    expect(await leads()).toHaveLength(0);
    expect((await db.query('select auth_user_id from public.customers')).rows).toEqual([{ auth_user_id: null }]);
  });

  it('reuses a closed lead for the same property and allows a separate lead for a different property', async () => {
    await enable();
    const customer = randomUUID();
    await db.query(
      "insert into public.customers(id,auth_user_id,full_name,phone,phone_verified_at) values($1,$2,'Khách',$3,now())",
      [customer, user, phone],
    );
    await db.query("insert into public.leads(customer_id,property_id,status,source) values($1,$2,'LOST','WebChat')", [
      customer,
      first,
    ]);
    const closed = (await leads())[0];
    for (const property of [first, second]) {
      await db.query("select pose_private.lead_behavior_record($1,$2,'booking')", [user, property]);
      await db.query(
        "insert into public.appointments(customer_id,property_id,source,status,appointment_time) values($1,$2,'AI','SCHEDULED',now())",
        [customer, property],
      );
    }
    await evaluate();
    await evaluate();
    expect(await leads()).toMatchObject([
      { id: closed.id, property_id: first, status: 'LOST', behavior_score: 60 },
      { property_id: second, status: 'NEW', behavior_score: 60 },
    ]);
    expect((await db.query('select action from public.lead_events order by action')).rows).toEqual([
      { action: 'lead_behavior_created' },
      { action: 'lead_behavior_renewed' },
    ]);
    await db.exec('savepoint duplicate_property_lead');
    await expect(
      db.query("insert into public.leads(customer_id,property_id,source) values($1,$2,'AIBehavior')", [
        customer,
        first,
      ]),
    ).rejects.toMatchObject({ code: '23505' });
    await db.exec('rollback to savepoint duplicate_property_lead');
    expect(await leads()).toHaveLength(2);
  });

  it('revokes tracking, restricts workers, and accepts a handoff without creating a lead', async () => {
    await enable();
    await claim('authenticated');
    await rpc('pose_record_property_view', [first]);
    await rpc('pose_lead_behavior_preference', [false]);
    expect(await rpc('pose_record_property_view', [first])).toMatchObject({ recorded: false });
    await rpc('pose_ai_request_handoff', [session, 'Khách muốn tư vấn', null, null, randomUUID()]);
    await db.exec('reset role');
    expect((await db.query('select lead_id from public.lead_tasks')).rows).toEqual([{ lead_id: null }]);
    expect((await db.query('select source,lead_id from public.property_inquiries')).rows).toEqual([
      { source: 'CustomerWeb', lead_id: null },
    ]);
    expect((await db.query('select 1 from pose_private.lead_behavior_signals')).rows).toHaveLength(0);
    expect(await leads()).toHaveLength(0);
    const permissions = await db.query<{ worker: boolean; website: boolean; guest: boolean }>(`
      select has_function_privilege('authenticated','public.pose_system_evaluate_lead_behavior(integer)','execute') worker,
        has_function_privilege('authenticated','public.pose_submit_inquiry(jsonb,uuid)','execute') website,
        has_function_privilege('service_role','public.pose_submit_browser_inquiry(jsonb,uuid,text)','execute') guest
    `);
    expect(permissions.rows[0]).toEqual({ worker: false, website: false, guest: false });
  });

  it('uses a legacy lead with an unambiguous property and preserves its operational data', async () => {
    await enable();
    const customer = randomUUID();
    const legacyId = randomUUID();
    await db.query(
      "insert into public.customers(id,auth_user_id,full_name,phone,phone_verified_at) values($1,$2,'Khách',$3,now())",
      [customer, user, phone],
    );
    await db.query(
      "insert into public.leads(id,customer_id,status,source,lead_score) values($1,$2,'CONTACTED','Inquiry',55)",
      [legacyId, customer],
    );
    await db.query(
      "insert into public.appointments(customer_id,lead_id,property_id,source,status,appointment_time) values($1,$2,$3,'AI','SCHEDULED',now())",
      [customer, legacyId, first],
    );
    await evaluate();
    expect(await leads()).toMatchObject([
      { id: legacyId, property_id: first, status: 'CONTACTED', behavior_score: 60, lead_score: 55 },
    ]);
    expect((await db.query('select source from public.leads where id=$1', [legacyId])).rows).toEqual([
      { source: 'Inquiry' },
    ]);
  });

  it('retries a failed evaluation without losing the saved appointment', async () => {
    await enable();
    await claim('authenticated');
    const start = new Date(Date.now() + 3 * 86400000);
    start.setUTCHours(5, 0, 0, 0);
    const booked = await rpc<{ appointment_id: string }>('pose_ai_create_appointment', [
      first,
      start.toISOString(),
      null,
      sales,
      null,
      session,
      randomUUID(),
      phone,
    ]);
    await db.exec('reset role');
    await db.exec("alter table public.leads add constraint simulate_insert_failure check (source<>'AIBehavior')");
    await claim('service_role');
    expect(await rpc('pose_system_evaluate_lead_behavior')).toMatchObject({ processed: 0, failed: 1 });
    await db.exec('reset role');
    expect((await db.query('select id,lead_id from public.appointments')).rows).toEqual([
      { id: booked.appointment_id, lead_id: null },
    ]);
    await db.exec('alter table public.leads drop constraint simulate_insert_failure');
    await db.exec('update pose_private.lead_behavior_queue set run_after=clock_timestamp()');
    await evaluate();
    expect(await leads()).toHaveLength(1);
  });

  it('confirms a chatbot action through the public RPC with the live catalog column name', async () => {
    await enable();
    const pendingId = randomUUID();
    await db.query(
      "insert into public.ai_pending_actions(id,session_id,user_id,tool,args,status,expires_at) values($1,$2,$3,'save_favorite',$4,'Pending',now()+interval '5 minutes')",
      [pendingId, session, user, JSON.stringify({ code: 'X' })],
    );
    await claim('authenticated');
    expect(await rpc('pose_ai_decide_pending', [pendingId, true])).toMatchObject({
      status: 'confirmed',
      result: { saved: true, property_id: first },
    });
    await db.exec('reset role');
    const signal = await db.query('select kind from pose_private.lead_behavior_signals where property_id=$1', [first]);
    expect(signal.rows).toEqual([{ kind: 'favorite' }]);
    const privileges = await db.query(`
      select has_function_privilege('authenticated','pose_private.ai_pending_decide(uuid,boolean,jsonb)','execute') direct,
        has_function_privilege('anon','public.pose_ai_decide_pending(uuid,boolean,jsonb)','execute') anonymous
    `);
    expect(privileges.rows).toEqual([{ direct: false, anonymous: false }]);
  });

  it('keeps legacy appointments visible when the customer is only linked through the lead', async () => {
    const customer = randomUUID();
    const lead = randomUUID();
    const appointment = randomUUID();
    await db.query("insert into public.customers(id,auth_user_id,full_name,phone) values($1,$2,'Khách cũ',$3)", [
      customer,
      user,
      phone,
    ]);
    await db.query("insert into public.leads(id,customer_id,source) values($1,$2,'Inquiry')", [lead, customer]);
    await db.query(
      "insert into public.appointments(id,lead_id,sales_id,source,appointment_time) values($1,$2,$3,'Sales',now())",
      [appointment, lead, sales],
    );
    const list = await db.query("select pose_private.appointment_list('{}'::jsonb,1,10) as result");
    expect(list.rows).toMatchObject([
      { result: { total: 1, items: [{ id: appointment, customer: { id: customer } }] } },
    ]);
  });
});
