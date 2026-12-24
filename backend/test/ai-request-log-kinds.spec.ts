import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { vi } from 'vitest';

const { authClient, systemClient } = vi.hoisted(() => ({ authClient: vi.fn(), systemClient: vi.fn() }));
const { loggedRpcCalls } = vi.hoisted(() => ({ loggedRpcCalls: [] as unknown[][] }));

vi.mock('../src/modules/supabase/supabase.service.js', () => ({ authClient, systemClient }));

import { AI_REQUEST_KINDS, currentAiRequestSession, withAiRequestSession } from '../src/modules/ai/request-log.js';
import { promptVersion } from '../src/modules/ai/prompts.js';
import { structured } from '../src/modules/ai/llm.js';
import { recordLeadChatSignal } from '../src/modules/leads/lead-behavior.js';
import { z } from 'zod';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261223090000_ai_request_log_kinds.sql', import.meta.url),
  'utf8',
);
const imageKindMigration = readFileSync(
  new URL('../../supabase/migrations/20261224090000_ai_request_log_image_kind.sql', import.meta.url),
  'utf8',
);

describe('AI request log kinds migration', () => {
  it(
    'preserves old rows, adds exactly the ten kinds, rejects unknown values, and is repeatable',
    { timeout: 30_000 },
    async () => {
      const db = new PGlite();
      try {
        await db.exec(`
        create table public.ai_request_log (
          id uuid primary key default gen_random_uuid(), kind text not null,
          model text not null, latency_ms int not null default 0
        );
        alter table public.ai_request_log add constraint ai_request_log_kind_check
          check (kind in ('chat','query','rerank','answer_meta','needs','embed'));
      `);
        for (const [index, kind] of AI_REQUEST_KINDS.slice(0, 6).entries())
          await db.query('insert into public.ai_request_log(id,kind,model,latency_ms) values($1,$2,$3,$4)', [
            `00000000-0000-4000-8000-00000000000${index + 1}`,
            kind,
            `fixture-${index + 1}`,
            index + 10,
          ]);
        const oldRows = (
          await db.query<{ id: string; kind: string; model: string; latency_ms: number }>(
            'select id::text id,kind,model,latency_ms from public.ai_request_log order by id',
          )
        ).rows;
        for (const kind of AI_REQUEST_KINDS.slice(6))
          await expect(
            db.query('insert into public.ai_request_log(kind,model) values($1,$2)', [kind, 'fixture']),
          ).rejects.toThrow();
        await db.exec(migration);
        await db.exec(migration);
        await db.exec(imageKindMigration);
        await db.exec(imageKindMigration);
        expect(
          (
            await db.query<{ id: string; kind: string; model: string; latency_ms: number }>(
              'select id::text id,kind,model,latency_ms from public.ai_request_log order by id',
            )
          ).rows,
        ).toEqual(oldRows);
        for (const kind of AI_REQUEST_KINDS)
          await db.query('insert into public.ai_request_log(kind,model) values($1,$2)', [kind, 'fixture']);
        await expect(
          db.query("insert into public.ai_request_log(kind,model) values('unknown','fixture')"),
        ).rejects.toThrow();
        const constraint = (
          await db.query<{ definition: string }>(
            `select pg_get_constraintdef(oid) definition from pg_constraint
           where conrelid='public.ai_request_log'::regclass and conname='ai_request_log_kind_check'`,
          )
        ).rows[0].definition as string;
        expect([...constraint.matchAll(/'([^']+)'/g)].map((match) => match[1])).toEqual([...AI_REQUEST_KINDS]);
      } finally {
        await db.close();
      }
    },
  );
});

describe('structured AI request kind logging', () => {
  const schema = z.object({ value: z.string() });
  const names = [
    'rag_rerank',
    'search_query',
    'needs_v1',
    'answer_meta',
    'marketing_selection',
    'property_lead_intent',
    'lead_behavior_review',
  ] as const;
  const expected = {
    rag_rerank: ['rerank', `${promptVersion('rerank.system')}+${promptVersion('rerank.user')}`],
    search_query: ['query', promptVersion('query')],
    needs_v1: ['needs', promptVersion('needs')],
    answer_meta: ['answer_meta', promptVersion('answer-meta')],
    marketing_selection: ['marketing_selection', null],
    property_lead_intent: ['property_lead_intent', null],
    lead_behavior_review: ['lead_behavior_review', null],
  } as const;

  beforeEach(() => {
    vi.stubEnv('AI_API_URL', 'http://127.0.0.1:1234/v1');
    vi.stubEnv('AI_API_KEY', '');
    vi.stubEnv('VITEST', '');
    systemClient.mockReturnValue({ rpc: () => Promise.resolve({ error: null }) });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('logs the mapped kind and prompt version on success and failure', async () => {
    for (const name of names) {
      const rpc = vi.fn(() => Promise.resolve({ error: null }));
      systemClient.mockReturnValue({ rpc });
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                choices: [{ message: { content: '{"value":"ok"}' } }],
                usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
        ),
      );
      await structured(schema, name, [{ role: 'user', content: 'test' }]);
      await vi.waitFor(() => expect(rpc).toHaveBeenCalled());
      expect(rpc.mock.calls.at(-1)?.[1]).toMatchObject({
        p_kind: expected[name][0],
        p_prompt_name: name,
        p_prompt_version: expected[name][1],
        p_status: 'ok',
      });

      rpc.mockClear();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new Error('transport failure');
        }),
      );
      await expect(structured(schema, name, [{ role: 'user', content: 'test' }])).rejects.toThrow();
      await vi.waitFor(() => expect(rpc).toHaveBeenCalled());
      expect(rpc.mock.calls.at(-1)?.[1]).toMatchObject({
        p_kind: expected[name][0],
        p_prompt_name: name,
        p_prompt_version: expected[name][1],
        p_status: 'error',
      });
    }
  });
});

describe('lead intent request context', () => {
  beforeEach(() => {
    vi.stubEnv('LEAD_BEHAVIOR_ENABLED', 'true');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('VITEST', '');
    vi.stubEnv('AI_API_URL', 'http://127.0.0.1:1234/v1');
    vi.stubEnv('AI_API_KEY', '');
    authClient.mockReturnValue({
      rpc: () => ({ abortSignal: async () => ({ error: null, data: { enabled: true } }) }),
    });
    loggedRpcCalls.length = 0;
    systemClient.mockImplementation(() => ({
      rpc: vi.fn((name: string, args: unknown) => {
        loggedRpcCalls.push([name, args]);
        return name === 'pose_system_record_lead_chat'
          ? { abortSignal: async () => ({ error: null, data: false }) }
          : Promise.resolve({ error: null });
      }),
    }));
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              choices: [{ message: { content: '{"intent":"chat_price"}' } }],
              usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('keeps the session while clearing the outer turn context for the fire-and-forget signal', async () => {
    await withAiRequestSession(
      'outer-session',
      async () => {
        await withAiRequestSession(
          'turn-session',
          async () => {
            await recordLeadChatSignal(
              'access',
              '11111111-1111-4111-8111-111111111111',
              'lead-session',
              '22222222-2222-4222-8222-222222222222',
              'Giá căn này bao nhiêu?',
            );
            expect(currentAiRequestSession()).toBe('turn-session');
          },
          'turn-id',
          'preview',
        );
        expect(currentAiRequestSession()).toBe('outer-session');
        await structured(z.object({ intent: z.enum(['chat_price', 'chat_detail', 'none']) }), 'property_lead_intent', [
          { role: 'user', content: 'outer-context-test' },
        ]);
      },
      'turn-id',
      'preview',
    );
    await vi.waitFor(
      () => expect(loggedRpcCalls.filter(([name]) => name === 'pose_system_log_ai_request')).toHaveLength(2),
      { timeout: 5000 },
    );
    const logCalls = loggedRpcCalls.filter(([name]) => name === 'pose_system_log_ai_request');
    expect(logCalls).toHaveLength(2);
    expect(logCalls[0][1]).toMatchObject({
      p_session_id: 'lead-session',
      p_turn_id: null,
      p_question_preview: null,
      p_kind: 'property_lead_intent',
      p_prompt_version: null,
    });
    expect(logCalls[1][1]).toMatchObject({
      p_session_id: 'outer-session',
      p_turn_id: 'turn-id',
      p_question_preview: 'preview',
      p_kind: 'property_lead_intent',
      p_prompt_name: 'property_lead_intent',
    });
  });
});
