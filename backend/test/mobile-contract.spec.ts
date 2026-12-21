import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { AiService } from '../src/modules/ai/ai.service.js';

describe('mobile Bearer contract', () => {
  let app: INestApplication;
  let provider: Server;
  let role: 'User' | 'Sales' = 'User';
  const userId = '00000000-0000-4000-8000-000000000003';

  beforeAll(async () => {
    provider = createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const url = new URL(req.url || '/', 'http://provider.test');
      const reply = (body: unknown) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (url.pathname.endsWith('/user'))
        return reply({
          id: userId,
          email: 'mobile@example.test',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          user_metadata: {},
          app_metadata: {},
        });
      if (url.pathname.endsWith('/pose_access_context'))
        return reply({ user_id: userId, role, active: true, session_valid: true });
      if (url.pathname.endsWith('/token'))
        return reply({
          access_token: 'mobile-access',
          refresh_token: 'mobile-refresh',
          expires_in: 3600,
          user: {
            id: userId,
            email: 'mobile@example.test',
            email_confirmed_at: '2026-01-01T00:00:00Z',
            user_metadata: {},
            app_metadata: {},
          },
        });
      if (url.pathname.includes('/rest/v1/')) return reply([]);
      return reply({});
    });
    await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
    vi.stubEnv('SUPABASE_URL', `http://127.0.0.1:${(provider.address() as AddressInfo).port}`);
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'fixture-public');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'fixture-secret');
    vi.stubEnv('FRONTEND_URL', 'https://web.example');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('AI_MODEL', 'fixture');
    vi.spyOn(AiService.prototype, 'chat').mockImplementation(
      async () =>
        new Response('event: done\ndata: {"message":"Xin chào"}\n\n', {
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        }),
    );
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
    vi.unstubAllEnvs();
  });

  const userEndpoints: [string, string, unknown?][] = [
    ['GET', '/api/account/profile'],
    ['GET', '/api/catalog/projects'],
    ['GET', '/api/catalog/properties'],
    ['GET', '/api/catalog/search'],
    ['GET', '/api/customer/favorites'],
    ['GET', '/api/customer/inquiries'],
    ['GET', '/api/notifications'],
    ['GET', '/api/customer/appointments'],
    ['GET', '/api/ai/sessions'],
    ['GET', '/api/ai/appointments/options'],
    ['GET', '/api/ai/sessions/00000000-0000-4000-8000-000000000001'],
    ['POST', '/api/notifications/read-all', {}],
    ['POST', '/api/notifications/devices', { token: 'abcdefghijklmnopqrstuv', platform: 'android' }],
    ['POST', '/api/customer/appointments/00000000-0000-4000-8000-000000000001/cancel', {}],
    ['POST', '/api/ai/handoff', {}],
    ['POST', '/api/ai/appointments', {}],
    ['POST', '/api/ai/chat/stream', { message: 'Cảm ơn', store_transcript: false }],
  ];
  const salesEndpoints: [string, string, unknown?][] = [
    ['GET', '/api/sales/options'],
    ['GET', '/api/sales/activities'],
    ['GET', '/api/sales/leads'],
    ['GET', '/api/sales/appointments'],
    ['GET', '/api/sales/properties'],
    ['GET', '/api/sales/summary'],
    ['GET', '/api/notifications'],
    ['GET', '/api/appointments'],
    ['POST', '/api/notifications/read-all', {}],
    ['POST', '/api/appointments', {}],
    ['PATCH', '/api/sales/leads/00000000-0000-4000-8000-000000000001', {}],
  ];

  for (const [method, path, body] of userEndpoints)
    it(`allows User mobile ${method} ${path} without cookies`, async () => {
      role = 'User';
      const result = await request(app.getHttpServer())
        [method.toLowerCase() as 'get'](path)
        .set('X-POSE-Client', 'mobile')
        .set('Authorization', 'Bearer mobile-access')
        .set(
          path === '/api/ai/chat/stream' ? 'Accept' : 'X-Test',
          path === '/api/ai/chat/stream' ? 'text/event-stream' : '1',
        )
        .send(body);
      expect([401, 403]).not.toContain(result.status);
      expect(result.headers['set-cookie']).toBeUndefined();
      if (path === '/api/ai/chat/stream') {
        expect(result.headers['content-type']).toMatch(/^text\/event-stream\b/);
        expect(result.text).toContain('data:');
      }
    });
  for (const [method, path, body] of salesEndpoints)
    it(`allows Sales mobile ${method} ${path} without cookies`, async () => {
      role = 'Sales';
      const result = await request(app.getHttpServer())
        [method.toLowerCase() as 'get'](path)
        .set('X-POSE-Client', 'mobile')
        .set('Authorization', 'Bearer mobile-access')
        .send(body);
      expect([401, 403]).not.toContain(result.status);
      expect(result.headers['set-cookie']).toBeUndefined();
    });

  it('rejects a foreign Origin on one mutation per new module', async () => {
    for (const [method, path] of [
      ['post', '/api/notifications/read-all'],
      ['post', '/api/customer/appointments/00000000-0000-4000-8000-000000000001/cancel'],
      ['patch', '/api/sales/leads/00000000-0000-4000-8000-000000000001'],
    ] as const) {
      const result = await request(app.getHttpServer())
        [method](path)
        .set('X-POSE-Client', 'mobile')
        .set('Origin', 'https://evil.example')
        .set('Authorization', 'Bearer mobile-access')
        .send({});
      expect(result.status).toBe(403);
    }
  });
});
