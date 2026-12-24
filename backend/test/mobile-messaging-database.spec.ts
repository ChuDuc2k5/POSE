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
const notificationMessageFilter = readFileSync(
  new URL('../../supabase/migrations/20261223100000_mobile_notification_message_filter.sql', import.meta.url),
  'utf8',
);
const hardening = readFileSync(
  new URL('../../supabase/migrations/20261225090000_security_hardening.sql', import.meta.url),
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
  await db.exec('alter table public.notifications disable row level security');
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
    'grant all on public.users,public.customers,public.leads,public.lead_assignments,public.property_products,public.conversation_messages,public.conversations,public.notifications to service_role',
  );
  await db.exec('grant all on auth.users to service_role');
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
  it('filters message notifications after the migration without changing the function ACL', async () => {
    await db.exec('reset role');
    const authIds = (await db.query<{ id: string }>('select id::text id from auth.users order by id')).rows.map(
      (row) => row.id,
    );
    expect(authIds).toEqual(expect.arrayContaining([ids.userAuth, ids.salesAuth]));
    await db.query(
      "insert into public.notifications(user_id,kind,title,body,dedupe_key) values($1,'message','Message','For user',$2)",
      [ids.userAuth, 'message-user'],
    );
    await db.query(
      "insert into public.notifications(user_id,kind,title,body,dedupe_key) values($1,'message','Other','For other',$2)",
      [ids.salesAuth, 'message-other'],
    );
    await db.query(
      "insert into public.notifications(user_id,kind,title,body,dedupe_key) values($1,'system','System','For user',$2),($1,'appointment','Appointment','For user',$3),($1,'lead','Lead','For user',$4),($1,'inquiry','Inquiry','For user',$5),($1,'property','Property','For user',$6)",
      [ids.userAuth, 'system-user', 'appointment-user', 'lead-user', 'inquiry-user', 'property-user'],
    );
    const before = await db.query<{ proacl: string | null }>(
      "select p.proacl::text proacl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='pose_private' and p.proname='mobile_notifications'",
    );
    await actor(ids.userAuth);
    await db.exec('savepoint old_message_filter');
    await expect(call('pose_mobile_notifications', ['message', null, 1])).rejects.toThrow('INVALID_INPUT');
    await db.exec('rollback to savepoint old_message_filter');

    await db.exec('reset role');
    await db.exec(notificationMessageFilter.replace(/^begin;\s*|commit;\s*$/gim, ''));
    const after = await db.query<{ proacl: string | null }>(
      "select p.proacl::text proacl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='pose_private' and p.proname='mobile_notifications'",
    );
    expect(after.rows[0].proacl).toEqual(before.rows[0].proacl);
    await actor(ids.userAuth);

    const messages = (
      await call<{ items: { kind: string; user_id: string }[] }>('pose_mobile_notifications', ['message', null, 1])
    ).items;
    expect(messages).toHaveLength(1);
    expect(messages[0].kind).toBe('message');
    expect(messages[0].user_id).toBe(ids.userAuth);
    expect(
      (await call<{ items: { kind: string }[] }>('pose_mobile_notifications', ['system', null, 10])).items,
    ).toHaveLength(1);
    expect(
      (await call<{ items: { kind: string }[] }>('pose_mobile_notifications', [null, null, 10])).items.map(
        (item) => item.kind,
      ),
    ).toEqual(expect.arrayContaining(['message', 'system', 'appointment', 'lead', 'inquiry', 'property']));
    await db.exec('savepoint unknown_message_filter');
    await expect(call('pose_mobile_notifications', ['unknown', null, 10])).rejects.toThrow('INVALID_INPUT');
    await db.exec('rollback to savepoint unknown_message_filter');

    await system();
    await db.query(
      "insert into public.notifications(user_id,kind,title,body,dedupe_key,created_at) values($1,'message','Second','For user',$2,now()-interval '1 minute')",
      [ids.userAuth, 'message-user-2'],
    );
    await actor(ids.userAuth);
    const paged = await call<{ items: { id: string }[]; nextCursor: string | null }>('pose_mobile_notifications', [
      'message',
      null,
      1,
    ]);
    expect(paged.items).toHaveLength(1);
    expect(paged.nextCursor).toBeTruthy();
    const second = await call<{ items: { id: string }[] }>('pose_mobile_notifications', [
      'message',
      paged.nextCursor,
      1,
    ]);
    expect(second.items).toHaveLength(1);
    expect(second.items[0].id).not.toBe(paged.items[0].id);
    await system();
    await db.query("delete from public.notifications where dedupe_key like 'message-%' or dedupe_key like '%-user'");
  });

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

  describe('after the security hardening', () => {
    // Every rejected call aborts the transaction, so each one runs in a savepoint.
    const rejected = async (name: string, args: unknown[], message: string) => {
      await db.exec('savepoint rejected');
      await expect(call(name, args)).rejects.toThrow(message);
      await db.exec('rollback to savepoint rejected');
    };
    const suspend = async () => {
      await db.exec('reset role');
      await db.exec(`
        create or replace function pose_private.require_account() returns uuid language plpgsql stable as $$
          begin raise exception 'ACCOUNT_UNAUTHORIZED' using errcode='42501'; end $$;
      `);
    };
    beforeEach(async () => {
      await db.exec('reset role; set local check_function_bodies=off');
      await db.exec(hardening.replace(/^begin;\s*|^commit;\s*$/gim, ''));
      await db.query('insert into public.lead_assignments(lead_id,sales_id,is_active) values($1,$2,true)', [
        ids.lead,
        ids.salesAuth,
      ]);
    });

    it('keeps chat and notifications working, but not for a suspended account', async () => {
      await actor(ids.userAuth);
      const chat = await call<{ id: string }>('pose_mobile_conversation_create', [ids.property, null]);
      await call('pose_mobile_conversation_message', [
        chat.id,
        'c5000000-0000-4000-8000-000000000011',
        'text',
        'Xin chao',
        null,
        null,
      ]);
      await actor(ids.salesAuth, 'Sales');
      expect((await call<{ items: unknown[] }>('pose_mobile_conversations')).items).toHaveLength(1);
      expect(await call('pose_mobile_conversations_unread_count')).toEqual({ total: 1 });
      await call('pose_mobile_notifications', [null, null, 10]);
      await call('pose_mobile_notification_read_all');
      await call('pose_mobile_notification_device', ['t'.repeat(40), 'android']);

      await suspend();
      await actor(ids.salesAuth, 'Sales');
      for (const [name, args] of [
        ['pose_mobile_conversations', []],
        ['pose_mobile_conversations_unread_count', []],
        ['pose_mobile_conversation_messages', [chat.id, null, 30]],
        ['pose_mobile_conversation_read', [chat.id]],
        ['pose_mobile_notifications', [null, null, 10]],
        ['pose_mobile_notification_read_all', []],
        ['pose_mobile_notification_delete', [chat.id]],
        ['pose_mobile_notification_device', ['t'.repeat(40), 'android']],
      ] as [string, unknown[]][])
        await rejected(name, args, 'ACCOUNT_UNAUTHORIZED');
    });

    it('hides a conversation from an advisor who no longer has the customer', async () => {
      await actor(ids.userAuth);
      const chat = await call<{ id: string }>('pose_mobile_conversation_create', [ids.property, null]);
      await call('pose_mobile_conversation_message', [
        chat.id,
        'c5000000-0000-4000-8000-000000000012',
        'text',
        'So rieng',
        null,
        null,
      ]);
      await db.exec('reset role');
      await db.query('update public.lead_assignments set is_active=false where lead_id=$1', [ids.lead]);
      await actor(ids.salesAuth, 'Sales');
      expect((await call<{ items: unknown[] }>('pose_mobile_conversations')).items).toEqual([]);
      expect(await call('pose_mobile_conversations_unread_count')).toEqual({ total: 0 });
      await actor(ids.userAuth);
      expect((await call<{ items: unknown[] }>('pose_mobile_conversations')).items).toHaveLength(1);
    });

    it('accepts only the photo path the backend creates', async () => {
      await actor(ids.userAuth);
      const chat = await call<{ id: string }>('pose_mobile_conversation_create', [ids.property, null]);
      const photo = 'c6000000-0000-4000-8000-000000000001';
      const image = (path: string | null, client = 'c5000000-0000-4000-8000-000000000013') => [
        chat.id,
        photo,
        client,
        path,
      ];
      for (const path of [
        null,
        `${chat.id}/../../../../bucket/other/empty`,
        `${chat.id}/${photo}.svg`,
        `${chat.id}/${photo}.png/../x`,
        `${photo}/${photo}.png`,
      ])
        await rejected('pose_mobile_conversation_image', image(path), 'FORBIDDEN');
      for (const type of ['jpeg', 'png', 'webp'])
        await expect(
          call('pose_mobile_conversation_image', image(`${chat.id}/${photo}.${type}`, crypto.randomUUID())),
        ).resolves.toMatchObject({ kind: 'image' });
    });

    it('tells a customer without any request why they cannot chat yet', async () => {
      await db.exec('reset role');
      await db.query('update public.customers set auth_user_id=null where id=$1', [ids.customer]);
      await actor(ids.userAuth);
      await rejected('pose_mobile_conversation_create', [ids.property, null], 'CUSTOMER_REQUIRED');
    });

    it("lets the assistant prepare a card only in the customer's own chat", async () => {
      const own = 'c7000000-0000-4000-8000-000000000001';
      const foreign = 'c7000000-0000-4000-8000-000000000002';
      await db.exec('reset role');
      await db.exec(`
        alter table public.ai_pending_actions alter column id set default gen_random_uuid(),
          alter column status set default 'Pending',
          add column summary_vi text, add column idempotency_key text unique;
      `);
      await db.query('insert into public.ai_chat_sessions(id,user_id) values($1,$2),($3,$4)', [
        own,
        ids.userAuth,
        foreign,
        ids.salesAuth,
      ]);
      await actor(ids.userAuth);
      const args = (session: string) => [session, 'save_favorite', { code: 'P-1' }, 'Luu P-1', `${session}:key`];
      await expect(call('pose_ai_create_pending', args(own))).resolves.toMatchObject({ status: 'Pending' });
      await rejected('pose_ai_create_pending', args(foreign), 'SESSION_FORBIDDEN');
    });

    it('does not leave the internal helpers callable', async () => {
      await db.exec('reset role');
      const open = await db.query(`
        select p.proname from pg_proc p where p.pronamespace='pose_private'::regnamespace
          and (p.proname like 'conversation\\_%' or p.proname='notification_reminders')
          and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute'))
      `);
      expect(open.rows).toEqual([]);
    });
  });
});
