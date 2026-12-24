import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261224150000_push_delivery.sql', import.meta.url),
  'utf8',
);
const user = 'd1000000-0000-4000-8000-000000000001';
const other = 'd1000000-0000-4000-8000-000000000002';
const property = 'd2000000-0000-4000-8000-000000000001';
let db: PGlite;

async function system() {
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role: 'service_role' })]);
  await db.exec('set role service_role');
}
async function call(name: string) {
  return (await db.query<{ data: unknown }>(`select public.${name}(50) data`)).rows[0].data;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema pose_private;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt()->>'role','anon') $$;
    create table auth.users(id uuid primary key);
    create table public.notifications(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),kind text not null,title text not null,body text not null,data jsonb not null,dedupe_key text not null unique,read_at timestamptz,deleted_at timestamptz,created_at timestamptz not null default now(),push_status text not null default 'Pending',push_attempts integer not null default 0,push_error text,claimed_at timestamptz);
    create table public.notification_devices(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),token text not null unique,platform text not null);
    create table public.account_profiles(user_id uuid primary key references auth.users(id),notifications_enabled boolean not null default true);
    create table public.property_products(id uuid primary key,name text,location text);
    create table public.property_media(id uuid primary key default gen_random_uuid(),property_id uuid,media_type text,visibility text,visible boolean default true,removed boolean default false,sort_order integer default 0);
    create table pose_private.marketing_email_outbox(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),property_ids uuid[] not null,status text not null default 'Pending',created_at timestamptz not null default now());
    create or replace function pose_private.create_notification(p_user uuid,p_kind text,p_title text,p_body text,p_data jsonb,p_key text) returns uuid language plpgsql security definer set search_path='' as $$ declare v_id uuid; begin insert into public.notifications(user_id,kind,title,body,data,dedupe_key) values(p_user,p_kind,p_title,p_body,p_data,p_key) on conflict(dedupe_key) do nothing returning id into v_id; return v_id; end $$;
    create function public.pose_system_notification_claim(integer) returns jsonb language sql as $$ select '{}'::jsonb $$;
    revoke all on function public.pose_system_notification_claim(integer) from public,anon,authenticated;
    grant execute on function public.pose_system_notification_claim(integer) to service_role;
    grant usage,create on schema pose_private to service_role;
    grant all on public.notifications,public.notification_devices,public.account_profiles,public.property_products,public.property_media,auth.users,pose_private.marketing_email_outbox to service_role;
  `);
  await db.query('insert into auth.users(id) values($1),($2)', [user, other]);
  await db.query('insert into public.property_products(id,name,location) values($1,$2,$3)', [
    property,
    'Căn mẫu',
    'Quận 1',
  ]);
  await db.exec(migration);
  await db.exec(migration);
});
afterAll(async () => await db?.close());

describe('push delivery database contract', () => {
  it('creates one property notification per outbox row with the requested body', async () => {
    await system();
    const second = randomUUID();
    await db.query('insert into public.property_products(id,name,location) values($1,$2,$3)', [
      second,
      'Căn hai',
      'Quận 2',
    ]);
    const one = randomUUID();
    const many = randomUUID();
    await db.query(
      'insert into pose_private.marketing_email_outbox(id,user_id,property_ids) values($1,$2,$3),($4,$2,$5)',
      [one, user, [property], many, [property, second]],
    );
    const rows = await db.query<{ title: string; body: string; dedupe_key: string }>(
      'select title,body,dedupe_key from public.notifications order by created_at',
    );
    expect(rows.rows).toContainEqual({
      title: 'Có căn phù hợp với bạn',
      body: 'Căn mẫu · Quận 1',
      dedupe_key: `property-match:${one}`,
    });
    expect(rows.rows).toContainEqual({
      title: 'Có căn phù hợp với bạn',
      body: 'Căn mẫu và 1 căn khác phù hợp với bạn.',
      dedupe_key: `property-match:${many}`,
    });
    expect(
      (await db.query<{ count: string }>('select count(*)::text count from pose_private.marketing_email_outbox'))
        .rows[0].count,
    ).toBe('2');
  });

  it('does not roll back an outbox row when notification creation fails', async () => {
    await db.exec('reset role');
    await db.exec(
      "create or replace function pose_private.create_notification(p_user uuid,p_kind text,p_title text,p_body text,p_data jsonb,p_key text) returns uuid language plpgsql security definer set search_path='' as $$ begin raise exception 'forced'; end $$",
    );
    await system();
    const id = randomUUID();
    await db.query('insert into pose_private.marketing_email_outbox(id,user_id,property_ids) values($1,$2,$3)', [
      id,
      user,
      [property],
    ]);
    expect(
      (
        await db.query<{ count: string }>(
          'select count(*)::text count from pose_private.marketing_email_outbox where id=$1',
          [id],
        )
      ).rows[0].count,
    ).toBe('1');
  });

  it('returns image metadata safely and suppresses devices when preferences are off', async () => {
    await system();
    const first = randomUUID();
    const selected = randomUUID();
    await db.query(
      "insert into public.property_media(id,property_id,media_type,visibility,visible,removed,sort_order) values($1,$2,'Image','Public',true,false,2),($3,$2,'Image','Public',true,false,1)",
      [first, property, selected],
    );
    await db.query('insert into public.notification_devices(user_id,token,platform) values($1,$2,$3)', [
      user,
      'abcdefghijklmnopqrstuv',
      'android',
    ]);
    const notification = randomUUID();
    await db.query(
      "insert into public.notifications(id,user_id,kind,title,body,data,dedupe_key) values($1,$2,'property','T','B',jsonb_build_object('id',$3::uuid),$4)",
      [notification, user, property, `image:${notification}`],
    );
    const claimed = (await call('pose_system_notification_claim')) as {
      items: { id: string; image_id: string; devices: unknown[] }[];
    };
    expect(claimed.items.find((item) => item.id === notification)).toMatchObject({
      image_id: selected,
      devices: [{ token: 'abcdefghijklmnopqrstuv', platform: 'android' }],
    });
    await db.query('insert into public.account_profiles(user_id,notifications_enabled) values($1,false)', [user]);
    const off = randomUUID();
    await db.query(
      "insert into public.notifications(id,user_id,kind,title,body,data,dedupe_key) values($1,$2,'system','T','B','{}',$3)",
      [off, user, `off:${off}`],
    );
    const offClaim = (await call('pose_system_notification_claim')) as { items: { id: string; devices: unknown[] }[] };
    expect(offClaim.items.find((item) => item.id === off)?.devices).toEqual([]);
  });

  it('returns null for malformed property ids and preserves claim grants', async () => {
    await system();
    const id = randomUUID();
    await db.query(
      "insert into public.notifications(id,user_id,kind,title,body,data,dedupe_key) values($1,$2,'property','T','B','{\"id\":\"bad\"}',$3)",
      [id, other, `bad:${id}`],
    );
    const claimed = (await call('pose_system_notification_claim')) as {
      items: { id: string; image_id: string | null }[];
    };
    expect(claimed.items.find((item) => item.id === id)?.image_id).toBeNull();
    const grants = await db.query(
      "select has_function_privilege('service_role','public.pose_system_notification_claim(integer)','execute') service,has_function_privilege('authenticated','public.pose_system_notification_claim(integer)','execute') authenticated,has_function_privilege('anon','public.pose_system_notification_claim(integer)','execute') anon",
    );
    expect(grants.rows[0]).toEqual({ service: true, authenticated: false, anon: false });
  });
});
