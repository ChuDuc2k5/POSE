import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261224200000_inquiry_consent_fix.sql', import.meta.url),
  'utf8',
);
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create schema pose_private;
    create table public.contact_consents(phone_e164 text,customer_id uuid,lead_id uuid,purpose text,status text,channel text,source text,evidence text,policy_version text,source_ref text);
    create unique index on public.contact_consents(source_ref,purpose) where source_ref is not null;
    create table public.property_inquiries(id uuid primary key,customer_id uuid,lead_id uuid,phone text,phone_verified boolean,consent jsonb,consent_evidence jsonb);
  `);
  await db.exec(migration);
  await db.exec(
    'create trigger bridge after insert or update on public.property_inquiries for each row execute function pose_private.inquiry_consent_bridge()',
  );
});
beforeEach(async () => {
  await db.exec('truncate public.contact_consents,public.property_inquiries');
});
afterAll(async () => {
  await db?.close();
});

async function send(verified: boolean, consent: object, evidence: object[] = []) {
  const id = randomUUID();
  await db.query("insert into public.property_inquiries values($1,gen_random_uuid(),null,'+84901234567',$2,$3,$4)", [
    id,
    verified,
    JSON.stringify(consent),
    JSON.stringify(evidence),
  ]);
  return id;
}
const consents = async () =>
  (
    await db.query<{ purpose: string; policy_version: string; evidence: string }>(
      'select purpose,policy_version,evidence from public.contact_consents order by purpose',
    )
  ).rows;

describe('inquiry consent', () => {
  it('saves the inquiry and records only what a verified customer allowed', async () => {
    const id = await send(true, { call: true, ai: false, zalo: true }, [
      { purpose: 'call', status: 'Granted', version: '2026-10-05' },
    ]);
    expect(await consents()).toEqual([{ purpose: 'Call', policy_version: '2026-10-05', evidence: `${id}: Granted` }]);
  });

  it('does not record the same consent twice', async () => {
    await send(true, { call: true });
    await db.exec("update public.property_inquiries set phone='+84901234567'");
    expect(await consents()).toHaveLength(1);
  });

  it('records nothing before the phone is verified', async () => {
    await send(false, { call: true });
    expect(await consents()).toEqual([]);
  });
});
