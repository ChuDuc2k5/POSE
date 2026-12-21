import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';

describe('mobile notification and summary HTTP contract', () => {
  let app: INestApplication;
  let provider: Server;
  let role = 'User';
  beforeAll(async () => {
    provider = createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const path = new URL(req.url || '/', 'http://provider.test').pathname;
      const reply = (body: unknown) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (path.endsWith('/user'))
        return reply({
          id: '00000000-0000-4000-8000-000000000003',
          email: 'mobile@test',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          user_metadata: {},
          app_metadata: {},
        });
      if (path.endsWith('/pose_access_context'))
        return reply({ user_id: '00000000-0000-4000-8000-000000000003', role, active: true, session_valid: true });
      if (path.includes('/rpc/pose_mobile_notifications'))
        return reply({ items: [], nextCursor: null, unreadCount: 0 });
      if (path.includes('/rpc/pose_sales_summary'))
        return reply({
          newLeads: 0,
          hotLeads: 0,
          appointmentsToday: 0,
          upcomingAppointments: [],
          recentActivities: [],
        });
      if (path.includes('/rpc/pose_customer_appointments')) return reply({ items: [], page: 1, pageSize: 50 });
      return reply({ ok: true });
    });
    await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
    vi.stubEnv('SUPABASE_URL', `http://127.0.0.1:${(provider.address() as AddressInfo).port}`);
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'fixture-public');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'fixture-secret');
    vi.stubEnv('FRONTEND_URL', 'https://web.example');
    vi.stubEnv('NODE_ENV', 'test');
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
  const mobile = (method: 'get' | 'post' | 'delete', path: string) =>
    request(app.getHttpServer())
      [method](path)
      .set('X-POSE-Client', 'mobile')
      .set('Authorization', 'Bearer mobile-access');
  it('returns notification and summary success shapes', async () => {
    role = 'User';
    const list = await mobile('get', '/api/notifications').expect(200);
    expect(list.body).toEqual({ items: [], nextCursor: null, unreadCount: 0 });
    role = 'Sales';
    const summary = await mobile('get', '/api/sales/summary').expect(200);
    expect(summary.body.upcomingAppointments).toEqual([]);
  });
  it('rejects validation errors and forbidden roles', async () => {
    role = 'User';
    await mobile('get', '/api/notifications?kind=bad').expect(400);
    await mobile('get', '/api/notifications?cursor=bad').expect(400);
    await mobile('post', '/api/notifications/devices').send({ token: 'short', platform: 'windows' }).expect(400);
    role = 'Admin';
    await mobile('get', '/api/notifications').expect(403);
    await mobile('get', '/api/sales/summary').expect(403);
    role = 'Sales';
    await mobile('get', '/api/customer/appointments').expect(403);
  });
  it('does not set cookies and rejects foreign mutation origins', async () => {
    role = 'User';
    const result = await mobile('post', '/api/notifications/read-all').send({}).expect(200);
    expect(result.headers['set-cookie']).toBeUndefined();
    await mobile('post', '/api/notifications/read-all').set('Origin', 'https://evil.example').send({}).expect(403);
  });
});
