import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261224190000_account_deletion.sql', import.meta.url),
  'utf8',
);
// The hardening migration re-creates the same function to clear the lead history too.
const eraseFunction = 'create or replace function pose_private.erase_customer_account(';
const hardenedErase =
  eraseFunction +
  readFileSync(new URL('../../supabase/migrations/20261225090000_security_hardening.sql', import.meta.url), 'utf8')
    .replace(/\r/g, '')
    .split(eraseFunction)[1]
    .split('$$;')[0] +
  '$$;';
const person = randomUUID();
const neighbour = randomUUID();
const staff = randomUUID();
let db: PGlite;

async function as(role: 'service_role' | 'authenticated', id = person) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id, role })]);
  await db.exec(`set role ${role}`);
}
async function erase(id = person) {
  await as('service_role');
  const result = await db.query<{ data: Record<string, string[]> }>(
    'select public.pose_system_erase_customer_account($1) data',
    [id],
  );
  await db.exec('reset role');
  return result.rows[0].data;
}
async function rows<T = Record<string, unknown>>(query: string, args: unknown[] = []) {
  await db.exec('reset role');
  return (await db.query<T>(query, args)).rows;
}

/** One customer with a row in every table that knows something about them. */
async function seed(id: string, phone: string) {
  const customer = randomUUID();
  const lead = randomUUID();
  const chat = randomUUID();
  const talk = randomUUID();
  const call = randomUUID();
  const member = randomUUID();
  const run = (query: string, args: unknown[]) => db.query(query, args);
  await run(
    "insert into public.account_profiles values($1::uuid,'Lê Bí Mật',$2,true,($1::uuid)::text||'/me.png',3,now())",
    [id, phone],
  );
  await run(
    "insert into public.customers(id,full_name,phone,email,address,notes,auth_user_id) values($1,'Lê Bí Mật',$2,'secret@test','12 Bí Mật','Bí Mật',$3)",
    [customer, phone, id],
  );
  await run(
    "insert into public.leads(id,customer_id,status,notes,needs) values($1,$2,'NEW','Bí Mật','{\"a\":\"Bí Mật\"}')",
    [lead, customer],
  );
  await run(
    "insert into public.lead_events(lead_id,actor_kind,action,after_data) values($1,'User','consent_recorded',$2)",
    [lead, JSON.stringify({ phone_e164: phone, evidence: 'Lê Bí Mật đồng ý', purpose: 'Call' })],
  );
  for (const [status, when] of [
    ['CONFIRMED', "now()+interval '1 day'"],
    ['COMPLETED', "now()-interval '9 days'"],
  ]) {
    const visit = randomUUID();
    await run(
      `insert into public.appointments(id,customer_id,sales_id,appointment_time,status,notes) values($1,$2,$3,${when},$4,'SĐT Bí Mật')`,
      [visit, customer, staff, status],
    );
    await run(
      "insert into public.appointment_events(appointment_id,actor_role,action,after_data) values($1,'Sales','edit','{\"notes\":\"Bí Mật\"}')",
      [visit],
    );
  }
  await run('insert into public.customer_property_favorites values($1,$2)', [id, randomUUID()]);
  await run('insert into public.property_views(customer_id,user_id) values($1,$2)', [customer, id]);
  for (const table of [
    'pose_private.marketing_email_permissions',
    'pose_private.marketing_selections',
    'pose_private.marketing_email_outbox',
    'pose_private.marketing_sent_properties',
    'pose_private.customer_interest_profiles',
    'pose_private.lead_behavior_reviews',
    'pose_private.lead_behavior_signals',
    'pose_private.lead_behavior_queue',
    'pose_private.lead_behavior_permissions',
    'public.notification_devices',
    'public.notifications',
    'public.ai_pending_actions',
  ])
    await run(`insert into ${table}(user_id) values($1)`, [id]);
  await run('insert into public.ai_chat_sessions(id,user_id) values($1,$2)', [chat, id]);
  await run("insert into public.ai_chat_messages(session_id,content) values($1,'Bí Mật')", [chat]);
  await run('insert into public.ai_action_log(session_id) values($1)', [chat]);
  await run("insert into public.ai_request_log(session_id,question_preview) values($1,'Bí Mật')", [chat]);
  await run("insert into public.ai_extracted_preferences(lead_id,source_session_id,evidence) values($1,$2,'Bí Mật')", [
    lead,
    chat,
  ]);
  await run('insert into public.conversations(id,customer_id) values($1,$2)', [talk, customer]);
  await run(
    "insert into public.conversation_messages(conversation_id,body,attachment_path) values($1,'Bí Mật',null),($1,null,$2)",
    [talk, `${talk}/photo.jpg`],
  );
  await run(
    "insert into public.calls(id,customer_id,phone_e164,recording_status,transcript_status) values($1,$2,$3,'Available','Available')",
    [call, customer, phone],
  );
  await run('insert into public.call_recordings values($1,$2)', [call, `${call}.wav`]);
  await run("insert into public.call_transcripts values($1,'Bí Mật')", [call]);
  await run("insert into public.call_turns values($1,'Bí Mật')", [call]);
  await run("insert into public.ai_analyses values($1,'Bí Mật')", [call]);
  await run('insert into public.campaign_customers values($1,$2,$3,$4)', [
    member,
    customer,
    phone,
    '{"name":"Bí Mật"}',
  ]);
  await run("insert into public.call_jobs(membership_id,status) values($1,'Pending'),($1,'Done')", [member]);
  await run('insert into public.contact_consents(id,customer_id,phone_e164) values(gen_random_uuid(),$1,$2)', [
    customer,
    phone,
  ]);
  await run(
    "insert into public.property_inquiries(user_id,customer_id,name,phone,email,message,preferred_time,request_payload) values($1,$2,'Lê Bí Mật',$3,'secret@test','Bí Mật','Bí Mật','{\"n\":\"Bí Mật\"}')",
    [id, customer, phone],
  );
  await run(
    "insert into public.lead_tasks(customer_id,lead_id,status,summary) values($1,$2,'Open','Bí Mật'),($1,$2,'Done','Bí Mật')",
    [customer, lead],
  );
  for (const [kind, about] of [
    ['lead', lead],
    ['message', talk],
  ])
    await run("insert into public.notifications values($1,$2,'Lê Bí Mật nhắn tin',jsonb_build_object('id',$3::text))", [
      staff,
      kind,
      about,
    ]);
  return { customer, lead, call, talk };
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema pose_private;
    create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role' $$;
    create table auth.users(id uuid primary key,raw_app_meta_data jsonb);
    create table public.account_profiles(user_id uuid primary key references auth.users,display_name text not null check(char_length(display_name) between 2 and 80),contact_phone text not null default '',notifications_enabled boolean not null default true,avatar_path text,version integer not null default 0,updated_at timestamptz);
    create table public.account_history(user_id uuid,action text not null,changed_fields jsonb not null default '[]',created_at timestamptz default now());
    create table public.customers(id uuid primary key,full_name varchar(255) not null,phone varchar(20) not null unique,email varchar,gender varchar,date_of_birth date,address text,source varchar,notes text,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),auth_user_id uuid unique references auth.users on delete restrict,phone_verified_at timestamptz);
    create table public.leads(id uuid primary key,customer_id uuid not null references public.customers,status text,notes text,needs jsonb not null default '{}',archived boolean not null default false,behavior_signals jsonb,version integer not null default 0,updated_at timestamptz);
    create table public.lead_events(lead_id uuid not null references public.leads,actor_id uuid,actor_kind text not null check(actor_kind in ('User','Sales','Admin','AI','System')),action text not null,reason text not null default '');
    create table public.lead_tasks(customer_id uuid,lead_id uuid,status text check(status in ('Open','Done','Cancelled')),summary text not null,updated_at timestamptz);
    create table public.appointments(id uuid primary key,customer_id uuid references public.customers,sales_id uuid,appointment_time timestamptz not null,status text not null,notes text,cancel_reason text,version integer not null default 0,updated_at timestamptz,idempotency_key text,payload_fingerprint text);
    create table public.appointment_events(appointment_id uuid references public.appointments,actor_id uuid,actor_role text,action text,reason text not null default '',before_data jsonb,after_data jsonb not null);
    create table public.customer_property_favorites(user_id uuid,property_id uuid);
    create table public.property_views(customer_id uuid,user_id uuid);
    create table public.notification_devices(user_id uuid); create table public.notifications(user_id uuid,kind text,body text,data jsonb);
    create table pose_private.marketing_email_permissions(user_id uuid); create table pose_private.marketing_selections(user_id uuid);
    create table pose_private.marketing_email_outbox(user_id uuid); create table pose_private.marketing_sent_properties(user_id uuid);
    create table pose_private.customer_interest_profiles(user_id uuid); create table pose_private.lead_behavior_reviews(user_id uuid);
    create table pose_private.lead_behavior_signals(user_id uuid); create table pose_private.lead_behavior_queue(user_id uuid);
    create table pose_private.lead_behavior_permissions(user_id uuid);
    create table public.ai_chat_sessions(id uuid primary key,user_id uuid references auth.users);
    create table public.ai_chat_messages(session_id uuid references public.ai_chat_sessions,content text);
    create table public.ai_action_log(session_id uuid references public.ai_chat_sessions);
    create table public.ai_request_log(session_id uuid,question_preview text);
    create table public.ai_pending_actions(user_id uuid);
    create table public.ai_extracted_preferences(lead_id uuid,source_session_id uuid references public.ai_chat_sessions,evidence text);
    create table public.conversations(id uuid primary key,customer_id uuid references public.customers);
    create table public.conversation_messages(conversation_id uuid references public.conversations on delete cascade,body text,attachment_path text);
    create table public.calls(id uuid primary key,customer_id uuid,phone_e164 text,recording_status text not null,transcript_status text not null);
    create table public.call_recordings(call_id uuid,recording_url text); create table public.call_transcripts(call_id uuid,content text);
    create table public.call_turns(call_id uuid references public.calls,text text); create table public.ai_analyses(call_id uuid,summary text);
    create table public.campaign_customers(id uuid primary key,customer_id uuid,phone_e164 text,snapshot jsonb not null);
    create table public.call_jobs(membership_id uuid,status text,cancel_reason text,updated_at timestamptz);
    create table public.contact_consents(id uuid primary key,customer_id uuid references public.customers,recorded_by uuid,phone_e164 text not null);
    create table public.contact_suppressions(phone_e164 text,lift_consent_id uuid references public.contact_consents);
    create table public.property_inquiries(user_id uuid,customer_id uuid,name text not null check(char_length(name) between 2 and 80),phone text not null check(phone ~ '^\\+[1-9][0-9]{7,14}$'),email text not null,message text not null,preferred_time text not null,request_payload jsonb not null);
    grant usage on schema auth,pose_private to authenticated,service_role;
  `);
  await db.exec(migration);
  await db.exec('alter table public.lead_events add column after_data jsonb');
  await db.exec(hardenedErase);
  await db.query('insert into auth.users values($1,null),($2,$4),($3,$5)', [
    person,
    neighbour,
    staff,
    '{"role":"User"}',
    '{"role":"Sales"}',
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

/** Every row of every table as text, to look for anything left behind. */
async function everything() {
  const tables = await rows<{ name: string }>(
    "select schemaname||'.'||tablename as name from pg_tables where schemaname in ('public','pose_private')",
  );
  let text = '';
  for (const { name } of tables)
    for (const row of await rows<{ row: string }>(`select t::text as row from ${name} t`))
      text += `${name} ${row.row}\n`;
  return text;
}

describe('account deletion', () => {
  it('leaves nothing personal anywhere and returns the files to remove', async () => {
    const mine = await seed(person, '+84901234567');
    expect(await everything()).toContain('Bí Mật');
    const files = await erase();
    expect(files).toEqual({
      avatars: [`${person}/me.png`],
      images: [`${mine.talk}/photo.jpg`],
      recordings: [`${mine.call}.wav`],
    });
    const left = await everything();
    for (const secret of ['Bí Mật', '901234567', 'secret@test', 'me.png', 'photo.jpg'])
      expect(left, secret).not.toContain(secret);
  });

  it('cancels only upcoming visits and closes the lead', async () => {
    const mine = await seed(person, '+84901234567');
    await erase();
    const visits = await rows('select status,cancel_reason from public.appointments order by appointment_time');
    expect(visits).toEqual([
      { status: 'COMPLETED', cancel_reason: null },
      { status: 'CANCELLED', cancel_reason: 'Khách hàng đã xoá tài khoản' },
    ]);
    expect(await rows("select actor_id from public.appointment_events where action='cancel'")).toEqual([
      { actor_id: person },
    ]);
    expect(await rows('select archived from public.leads where id=$1', [mine.lead])).toEqual([{ archived: true }]);
    expect(await rows('select status from public.lead_tasks order by status')).toEqual([
      { status: 'Cancelled' },
      { status: 'Done' },
    ]);
    expect(await rows('select status from public.call_jobs order by status')).toEqual([
      { status: 'Cancelled' },
      { status: 'Done' },
    ]);
  });

  it('does not touch another customer', async () => {
    await seed(neighbour, '+84907654321');
    const before = await everything();
    await seed(person, '+84901234567');
    await erase();
    const after = (await everything()).split('\n');
    for (const line of before.split('\n')) expect(after).toContain(line);
  });

  it('can run again, and frees the phone number for a new account', async () => {
    await seed(person, '+84901234567');
    await erase();
    expect(await erase()).toEqual({ avatars: [], images: [], recordings: [] });
    await seed(neighbour, '+84901234567');
  });

  it('works for an account that never did anything', async () => {
    expect(await erase()).toEqual({ avatars: [], images: [], recordings: [] });
    expect(await rows('select display_name from public.account_profiles')).toEqual([
      { display_name: 'Tài khoản đã xoá' },
    ]);
  });

  it('keeps a do-not-call record that points at a consent', async () => {
    const mine = await seed(person, '+84901234567');
    await db.query(
      "insert into public.contact_suppressions select '+84901234567',id from public.contact_consents where customer_id=$1",
      [mine.customer],
    );
    await erase();
    expect(await rows('select * from public.contact_suppressions')).toHaveLength(1);
  });

  it('refuses staff accounts and unknown ids', async () => {
    for (const id of [staff, randomUUID()]) {
      await db.exec('savepoint refused');
      await expect(erase(id)).rejects.toMatchObject({ code: '42501' });
      await db.exec('rollback to savepoint refused');
    }
  });

  it('cannot be called with a customer token', async () => {
    await as('authenticated');
    await expect(db.query('select public.pose_system_erase_customer_account($1)', [neighbour])).rejects.toMatchObject({
      code: '42501',
    });
  });
});
