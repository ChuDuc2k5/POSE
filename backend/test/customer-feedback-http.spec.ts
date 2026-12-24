import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';

const userId = '00000000-0000-4000-8000-000000000003';
const id = '00000000-0000-4000-8000-000000000004';

describe('customer feedback HTTP contract', () => {
  let app: INestApplication;
  let provider: Server;
  let role = 'User';
  let failure: { code: string; message: string } | null = null;
  let sent: { name: string; body: unknown }[] = [];

  beforeAll(async () => {
    provider = createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const url = new URL(req.url || '/', 'http://provider.test').pathname;
      const reply = (value: unknown, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(value));
      };
      if (url.endsWith('/user'))
        return reply({ id: userId, email: 'mobile@test', email_confirmed_at: '2026-01-01T00:00:00Z' });
      if (url.endsWith('/pose_access_context'))
        return reply({ user_id: userId, role, active: true, session_valid: true });
      sent.push({ name: url.split('/').pop()!, body: JSON.parse(raw || '{}') });
      if (failure) return reply(failure, 400);
      return reply({ id });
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
  beforeEach(() => {
    role = 'User';
    failure = null;
    sent = [];
  });
  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
    vi.unstubAllEnvs();
  });
  const mobile = (method: 'get' | 'post' | 'put', url: string) =>
    request(app.getHttpServer())
      [method]('/api' + url)
      .set('X-POSE-Client', 'mobile')
      .set('Authorization', 'Bearer mobile-access');
  const report = `/customer/properties/${id}/report`;
  const review = `/customer/appointments/${id}/review`;

  it('passes a report and a review to the database', async () => {
    await mobile('post', report).send({ reason: 'Sold', note: ' Đã bán ' }).expect(200);
    const saved = await mobile('put', review).send({ rating: 5, comment: 'Tốt' }).expect(200);
    expect(saved.body).toEqual({ item: { id } });
    expect(sent).toEqual([
      { name: 'pose_report_property', body: { p_property: id, p_reason: 'Sold', p_note: 'Đã bán' } },
      { name: 'pose_review_appointment', body: { p_id: id, p_rating: 5, p_comment: 'Tốt' } },
    ]);
  });

  it('refuses bad input before the database', async () => {
    for (const body of [
      {},
      { reason: 'Bad' },
      { reason: 'Other' },
      { reason: 'Sold', note: 1 },
      { reason: 'Sold', x: 1 },
    ])
      await mobile('post', report).send(body).expect(400);
    for (const body of [
      {},
      { rating: 0 },
      { rating: 6 },
      { rating: 4.5 },
      { rating: '5' },
      { rating: 5, comment: 'x'.repeat(1001) },
    ])
      await mobile('put', review).send(body).expect(400);
    await mobile('post', '/customer/properties/bad/report').send({ reason: 'Sold' }).expect(404);
    expect(sent).toEqual([]);
  });

  it('explains database refusals', async () => {
    failure = { code: '53300', message: 'REPORT_LIMIT' };
    await mobile('post', report).send({ reason: 'Sold' }).expect(429);
    failure = { code: 'P0002', message: 'NOT_FOUND' };
    await mobile('post', report).send({ reason: 'Sold' }).expect(404);
    failure = { code: 'P0003', message: 'NOT_REVIEWABLE' };
    expect((await mobile('put', review).send({ rating: 5 }).expect(409)).body.code).toBe('NOT_REVIEWABLE');
  });

  it('keeps customer and admin functions apart', async () => {
    await mobile('get', '/admin/feedback').expect(403);
    await mobile('post', `/admin/property-reports/${id}/resolve`).expect(403);
    await request(app.getHttpServer()).get('/api/admin/feedback').expect(401);
    await request(app.getHttpServer())
      .post('/api' + report)
      .send({ reason: 'Sold' })
      .expect(403);
    role = 'Admin';
    await mobile('post', report).send({ reason: 'Sold' }).expect(403);
    await mobile('put', review).send({ rating: 5 }).expect(403);
    expect(sent).toEqual([]);
  });
});
