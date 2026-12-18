import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const fixture = read('./fixtures/lead-behavior-schema.sql');
const migrations = [
  '../../supabase/migrations/20261207090000_proactive_property_leads.sql',
  '../../supabase/migrations/20261211090000_proactive_leads_require_contact_phone.sql',
  '../../supabase/migrations/20261217090000_ai_behavior_review_marketing_email.sql',
  '../../supabase/migrations/20261218090000_ai_marketing_selection.sql',
  '../../supabase/migrations/20261218100000_marketing_outbox_at_most_once.sql',
].map(read);
const user = '1b000000-0000-4000-8000-000000000001';
const other = '1b000000-0000-4000-8000-000000000003';
const first = '1c000000-0000-4000-8000-000000000001';
const second = '1c000000-0000-4000-8000-000000000002';
const third = '1c000000-0000-4000-8000-000000000003';
const session = '1d000000-0000-4000-8000-000000000001';
const phone = '+84912345678';
const decision = { temperature: 'WARM', reason: 'Khách xem lại và hỏi giá căn này.', model: 'test-model' };
const profile = {
  property_types: ['Apartment'],
  locations: ['Quận 1'],
  transaction_type: 'Sale',
  price_min: 3000000000,
  price_max: 4000000000,
  bedrooms: 2,
  summary: 'Quan tâm căn hộ 2 phòng ngủ ở Quận 1, khoảng 3–4 tỷ.',
};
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

async function system<T>(name: string, args: unknown[] = []) {
  await claim('service_role');
  try {
    return await rpc<T>(name, args);
  } finally {
    await db.exec('reset role');
  }
}

async function rejects(run: () => Promise<unknown>, expected: Record<string, unknown>) {
  await db.exec('savepoint expected_error');
  await expect(run()).rejects.toMatchObject(expected);
  await db.exec('rollback to savepoint expected_error; reset role');
}

async function evaluate() {
  const result = await system<{ failed: number }>('pose_system_evaluate_lead_behavior');
  expect(result.failed).toBe(0);
}

async function enableBehavior(id = user) {
  await claim('authenticated', id);
  await rpc('pose_lead_behavior_preference', [true]);
  await db.exec('reset role');
  await db.query("update pose_private.lead_behavior_permissions set enabled_at=now()-interval '10 days'");
}

// view 10 + favorite 15 + chat_price 20 = 45: above the review gate, below the rule.
async function interested(property = first) {
  await db.query("select pose_private.lead_behavior_record($1,$2,'view')", [user, property]);
  await db.query('insert into public.customer_property_favorites values($1,$2) on conflict do nothing', [
    user,
    property,
  ]);
  await db.query("select pose_private.lead_behavior_record($1,$2,'favorite')", [user, property]);
  await system('pose_system_record_lead_chat', [session, user, property, 'chat_price']);
}

const leads = async () =>
  (
    await db.query<{ property_id: string; behavior_qualification: { ai?: Record<string, unknown> } }>(
      'select property_id,behavior_qualification from public.leads order by property_id',
    )
  ).rows;
const review = async (property = first) =>
  (
    await db.query<{ status: string; score: number }>(
      'select status,score from pose_private.lead_behavior_reviews where user_id=$1 and property_id=$2',
      [user, property],
    )
  ).rows[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(fixture);
  await db.exec(`alter table public.property_products add column property_type text, add column transaction_type text,
    add column price numeric, add column area numeric, add column bedrooms integer,
    add column updated_at timestamptz not null default now()`);
  for (const sql of migrations) await db.exec(sql);
}, 30000);
beforeEach(async () => {
  await db.exec('begin');
  for (const [id, email] of [
    [user, 'client@example.test'],
    [other, 'other@example.test'],
  ])
    await db.query(
      'insert into auth.users(id,email,phone,phone_confirmed_at,email_confirmed_at) values($1,$2,$3,now(),now())',
      [id, email, id === user ? phone : '+84911111111'],
    );
  await db.query("insert into public.account_profiles values($1,'Khách test',$2)", [user, phone]);
  await db.query(
    `insert into public.property_products(id,code,name,location,publication,availability,property_type,transaction_type,price,area,bedrooms)
    values($1,'X','Căn X','Quận 1, TP.HCM','Published','Available','Apartment','Sale',3500000000,70,2),
          ($2,'Y','Căn Y','Quận 1, TP.HCM','Published','Available','Apartment','Sale',3200000000,65,2)`,
    [first, second],
  );
  await db.query('insert into public.ai_chat_sessions(id,user_id) values($1,$2)', [session, user]);
  await db.exec('delete from pose_private.marketing_property_events');
});
afterEach(async () => {
  await db.exec('rollback; reset role');
});
afterAll(async () => {
  await db?.close();
});

describe('AI review before creating a behaviour lead', () => {
  it('waits for the agent and creates the lead with its reason when approved', async () => {
    await enableBehavior();
    await interested();
    await evaluate();
    expect(await leads()).toHaveLength(0);
    expect(await review()).toEqual({ status: 'Pending', score: 45 });

    const claimed = await system<{ items: Record<string, unknown>[] }>('pose_system_lead_reviews_claim');
    expect(claimed.items).toHaveLength(1);
    const text = JSON.stringify(claimed.items[0]);
    expect(text).not.toContain(phone);
    expect(text).not.toContain('client@example.test');
    expect(text).not.toContain('Khách test');
    expect(claimed.items[0]).toMatchObject({
      property_id: first,
      score: 45,
      property: { code: 'X', price: 3500000000 },
    });
    expect((await system<{ items: unknown[] }>('pose_system_lead_reviews_claim')).items).toHaveLength(0);

    expect(await system('pose_system_lead_review_decide', [user, first, true, decision, profile])).toBe(true);
    await evaluate();
    const [lead] = await leads();
    expect(lead.property_id).toBe(first);
    expect(lead.behavior_qualification.ai).toMatchObject({
      create: true,
      reason: decision.reason,
      temperature: 'WARM',
    });
    expect(
      (await db.query('select source from pose_private.customer_interest_profiles where user_id=$1', [user])).rows,
    ).toEqual([{ source: 'AI' }]);
  });

  it('respects a decline until new evidence raises the score', async () => {
    await enableBehavior();
    await interested();
    await evaluate();
    await system('pose_system_lead_review_decide', [user, first, false, decision, null]);
    await evaluate();
    expect(await leads()).toHaveLength(0);
    expect(await review()).toMatchObject({ status: 'Declined' });
    await system('pose_system_record_lead_chat', [session, user, first, 'chat_detail']);
    await evaluate();
    expect(await review()).toEqual({ status: 'Pending', score: 60 });
    expect(await leads()).toHaveLength(0);
  });

  it('falls back to the 60-point rule when the agent has not answered for ten minutes', async () => {
    await enableBehavior();
    await interested();
    await system('pose_system_record_lead_chat', [session, user, first, 'chat_detail']);
    await evaluate();
    expect(await leads()).toHaveLength(0);
    await db.exec("update pose_private.lead_behavior_reviews set requested_at=now()-interval '11 minutes'");
    await db.exec('update pose_private.lead_behavior_queue set run_after=clock_timestamp()');
    await evaluate();
    expect(await review()).toMatchObject({ status: 'Fallback' });
    expect((await leads())[0].behavior_qualification.ai).toMatchObject({ create: true });
  });

  it('creates a booking lead without waiting for the agent and rejects invalid decisions', async () => {
    await enableBehavior();
    const customer = (
      await db.query<{ id: string }>(
        "insert into public.customers(auth_user_id,full_name,phone,phone_verified_at) values($1,'Khách',$2,now()) returning id",
        [user, phone],
      )
    ).rows[0].id;
    await db.query(
      "insert into public.appointments(customer_id,property_id,source,status,appointment_time) values($1,$2,'AI','SCHEDULED',now())",
      [customer, first],
    );
    await db.query("select pose_private.lead_behavior_record($1,$2,'booking')", [user, first]);
    await evaluate();
    expect(await leads()).toHaveLength(1);
    expect(await review()).toBeUndefined();
    await rejects(
      async () => {
        await claim('service_role');
        return rpc('pose_system_lead_review_decide', [user, first, true, { ...decision, temperature: 'X' }, null]);
      },
      { code: '22023' },
    );
    await rejects(
      async () => {
        await claim('authenticated');
        return rpc('pose_system_lead_reviews_claim');
      },
      { code: '42501' },
    );
  });
});

describe('Marketing email chosen by the AI agent', () => {
  const fourth = '1c000000-0000-4000-8000-000000000004';
  async function enableMarketing() {
    await claim('authenticated');
    const saved = await rpc<{ enabled: boolean }>('pose_marketing_email_preference', [true]);
    await db.exec('reset role');
    return saved;
  }
  // X is the seed (viewed, saved, asked the price); Y is a related unseen listing.
  async function interestedCustomer() {
    await enableBehavior();
    await interested();
    await enableMarketing();
  }
  async function listing(
    id: string,
    code: string,
    location: string,
    type: string,
    price: number,
    bedrooms: number,
    transaction = 'Sale',
  ) {
    await db.query(
      `insert into public.property_products(id,code,name,location,publication,availability,property_type,transaction_type,price,area,bedrooms)
      values($1,$2,'Căn '||$2,$3,'Published','Available',$4,$7,$5,70,$6)`,
      [id, code, location, type, price, bedrooms, transaction],
    );
  }
  const outbox = async () =>
    (
      await db.query<{
        kind: string;
        reason: string;
        property_ids: string[];
        status: string;
        pick_reasons: Record<string, string>;
      }>(
        'select kind,reason,property_ids,status,pick_reasons from pose_private.marketing_email_outbox order by created_at',
      )
    ).rows;
  const selections = async () =>
    (
      await db.query<{ kind: string; status: string; candidate_ids: string[]; decided_by: string | null }>(
        'select kind,status,candidate_ids,decided_by from pose_private.marketing_selections order by created_at',
      )
    ).rows;
  const plan = (cooldown = '72 hours', digest = '7 days') =>
    system<{ instant: number; digest: number; ruled: number }>('pose_system_marketing_plan', [cooldown, digest, 20]);
  const claimSelections = () =>
    system<{
      items: {
        id: string;
        kind: string;
        max_picks: number;
        interests: Record<string, unknown>[];
        candidates: { code: string }[];
      }[];
    }>('pose_system_marketing_selections_claim');
  const dueDigest = () =>
    db.exec("update pose_private.marketing_email_permissions set enabled_at=now()-interval '8 days'");

  it('requires behaviour analysis and a confirmed email before opting in', async () => {
    const optIn = async () => {
      await claim('authenticated');
      return rpc('pose_marketing_email_preference', [true]);
    };
    await rejects(optIn, { message: 'BEHAVIOR_REQUIRED' });
    await enableBehavior();
    await db.query('update auth.users set email_confirmed_at=null where id=$1', [user]);
    await rejects(optIn, { message: 'EMAIL_REQUIRED' });
    await db.query('update auth.users set email_confirmed_at=now() where id=$1', [user]);
    expect(await enableMarketing()).toMatchObject({
      enabled: true,
      behavior_enabled: true,
      email: 'client@example.test',
    });
  });

  it('scores candidates against each seed with an exact area and the same transaction type', async () => {
    await interestedCustomer();
    await listing(third, 'Z', 'Quận 10, TP.HCM', 'Apartment', 3500000000, 2);
    await listing(fourth, 'W', 'Quận 1, TP.HCM', 'Apartment', 3500000000, 2, 'Rent');
    const rows = (
      await db.query<{ property_id: string; relevance: number }>(
        'select * from pose_private.marketing_candidates($1)',
        [user],
      )
    ).rows;
    // Y: 4 matches x weight 3; Z: area "Quận 10" is not "Quận 1"; W: rent is excluded; X: already seen.
    expect(rows).toEqual([
      { property_id: second, relevance: 12 },
      { property_id: third, relevance: 9 },
    ]);
  });

  it('asks the agent about a new related listing and sends only what it picks, with its reason', async () => {
    await interestedCustomer();
    await listing(third, 'Z', 'Quận 1, TP.HCM', 'Apartment', 3800000000, 2);
    await listing(fourth, 'W', 'Quận 9, TP.HCM', 'House', 9000000000, 4);
    expect(await plan()).toEqual({ instant: 1, digest: 0, ruled: 0 });
    expect(await selections()).toMatchObject([{ kind: 'Instant', status: 'Pending', candidate_ids: [third] }]);
    expect(await outbox()).toEqual([]);

    const [item] = (await claimSelections()).items;
    expect(item).toMatchObject({ kind: 'Instant', max_picks: 1, candidates: [{ code: 'Z' }] });
    expect(item.interests[0]).toMatchObject({
      code: 'X',
      actions: expect.arrayContaining(['chat_price', 'favorite', 'view']),
    });
    const text = JSON.stringify(item);
    for (const secret of [phone, 'client@example.test', 'Khách test', user]) expect(text).not.toContain(secret);

    const why = 'Cùng khu Quận 1 và tầm giá với căn X bạn đã hỏi giá.';
    expect(await system('pose_system_marketing_select', [item.id, [{ code: 'Z', reason: why }], profile])).toEqual({
      queued: true,
      stale: false,
    });
    expect(await outbox()).toMatchObject([
      { kind: 'Instant', reason: 'New', property_ids: [third], pick_reasons: { [third]: why } },
    ]);
    expect(await system('pose_system_marketing_select', [item.id, [], null])).toEqual({ queued: false, stale: true });

    // A cheaper related listing inside the cooldown does not start another instant selection.
    await db.query('update public.property_products set price=3000000000 where id=$1', [second]);
    expect(await plan()).toMatchObject({ instant: 0 });

    const sending = await system<{ items: Record<string, unknown>[] }>('pose_system_marketing_claim');
    expect(sending.items[0]).toMatchObject({
      email: 'client@example.test',
      summary: profile.summary,
      properties: [{ id: third, pick_reason: why }],
    });
  });

  it('lets the agent decline, ignores picks it was not offered, and caps instant picks at one', async () => {
    await interestedCustomer();
    await listing(third, 'Z', 'Quận 1, TP.HCM', 'Apartment', 3800000000, 2);
    await dueDigest();
    await db.exec('delete from pose_private.marketing_property_events');
    expect(await plan()).toEqual({ instant: 0, digest: 1, ruled: 0 });
    let [item] = (await claimSelections()).items;
    expect(item.candidates.map((c) => c.code)).toEqual(['Y', 'Z']);
    expect(await system('pose_system_marketing_select', [item.id, [], profile])).toEqual({
      queued: false,
      stale: false,
    });
    expect(await outbox()).toEqual([]);
    expect(await plan()).toMatchObject({ digest: 0 });

    await db.exec("update pose_private.marketing_email_permissions set last_digest_at=now()-interval '8 days'");
    expect(await plan()).toMatchObject({ digest: 1 });
    [item] = (await claimSelections()).items;
    const reason = 'Phù hợp nhu cầu căn hộ Quận 1.';
    await system('pose_system_marketing_select', [
      item.id,
      [
        { code: 'X', reason },
        { code: 'Z', reason },
      ],
      null,
    ]);
    expect(await outbox()).toMatchObject([{ kind: 'Digest', property_ids: [third] }]);
  });

  it('falls back to strong rule matches when the agent has not answered for ten minutes', async () => {
    await interestedCustomer();
    await dueDigest();
    await db.exec('delete from pose_private.marketing_property_events');
    expect(await plan()).toMatchObject({ digest: 1 });
    await db.exec("update pose_private.marketing_selections set created_at=now()-interval '11 minutes'");
    expect(await plan()).toEqual({ instant: 0, digest: 0, ruled: 1 });
    expect(await selections()).toMatchObject([{ status: 'Done', decided_by: 'Rule' }]);
    expect(await outbox()).toMatchObject([{ kind: 'Digest', property_ids: [second], pick_reasons: {} }]);
  });

  it('unsubscribing cancels queued selections and emails', async () => {
    await interestedCustomer();
    await dueDigest();
    await db.exec('delete from pose_private.marketing_property_events');
    await plan();
    const token = (
      await db.query<{ unsubscribe_token: string }>(
        'select unsubscribe_token from pose_private.marketing_email_permissions where user_id=$1',
        [user],
      )
    ).rows[0].unsubscribe_token;
    expect(await system('pose_system_marketing_unsubscribe', [token])).toBe(true);
    expect(await selections()).toMatchObject([{ status: 'Cancelled' }]);
    expect((await claimSelections()).items).toHaveLength(0);
  });

  it('does not reclaim stale sending emails, while pending and definite failures still retry', async () => {
    await interestedCustomer();
    const stale = (
      await db.query<{ id: string }>(
        `insert into pose_private.marketing_email_outbox(user_id,kind,reason,property_ids,status,claimed_at,attempts)
       values($1,'Instant','New',array[$2::uuid],'Sending',now()-interval '11 minutes',1) returning id`,
        [user, first],
      )
    ).rows[0].id;
    const pending = (
      await db.query<{ id: string }>(
        `insert into pose_private.marketing_email_outbox(user_id,kind,reason,property_ids)
       values($1,'Instant','New',array[$2::uuid]) returning id`,
        [user, second],
      )
    ).rows[0].id;

    expect((await system<{ items: { id: string }[] }>('pose_system_marketing_claim')).items).toMatchObject([
      { id: pending },
    ]);
    expect(
      (await db.query('select status,last_error from pose_private.marketing_email_outbox where id=$1', [stale])).rows,
    ).toEqual([{ status: 'Failed', last_error: 'DELIVERY_UNKNOWN' }]);

    await system('pose_system_marketing_complete', [pending, false, 'SMTP_FAILED']);
    expect(
      (
        await db.query('select status,attempts,last_error from pose_private.marketing_email_outbox where id=$1', [
          pending,
        ])
      ).rows,
    ).toEqual([{ status: 'Pending', attempts: 1, last_error: 'SMTP_FAILED' }]);
    expect((await system<{ items: { id: string }[] }>('pose_system_marketing_claim')).items).toMatchObject([
      { id: pending },
    ]);
    await system('pose_system_marketing_complete', [pending, false, 'SMTP_FAILED']);
    expect(
      (
        await db.query('select status,attempts,last_error from pose_private.marketing_email_outbox where id=$1', [
          pending,
        ])
      ).rows,
    ).toEqual([{ status: 'Pending', attempts: 2, last_error: 'SMTP_FAILED' }]);
    expect((await system<{ items: { id: string }[] }>('pose_system_marketing_claim')).items).toMatchObject([
      { id: pending },
    ]);
    await system('pose_system_marketing_complete', [pending, false, 'SMTP_FAILED']);
    expect(
      (
        await db.query('select status,attempts,last_error from pose_private.marketing_email_outbox where id=$1', [
          pending,
        ])
      ).rows,
    ).toEqual([{ status: 'Failed', attempts: 3, last_error: 'SMTP_FAILED' }]);
  });

  it('turning behaviour analysis off removes the profile and the email opt-in', async () => {
    await interestedCustomer();
    await evaluate();
    await system('pose_system_lead_review_decide', [user, first, true, decision, profile]);
    await claim('authenticated');
    await rpc('pose_lead_behavior_preference', [false]);
    expect(await rpc('pose_marketing_email_preference')).toMatchObject({ enabled: false, behavior_enabled: false });
    await db.exec('reset role');
    expect((await db.query('select 1 from pose_private.customer_interest_profiles')).rows).toHaveLength(0);
  });
});
