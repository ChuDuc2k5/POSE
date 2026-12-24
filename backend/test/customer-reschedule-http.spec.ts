import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';

const userId = '00000000-0000-4000-8000-000000000003';
const id = '00000000-0000-4000-8000-000000000004';
const path = `/api/customer/appointments/${id}`;
const body = { start: '2026-12-26T07:00:00.000Z', from: '2026-12-25T02:00:00.000Z' };

describe('customer reschedule HTTP contract', () => {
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
      return url.endsWith('_slots') ? reply({ date: '2026-12-26', slots: [] }) : reply({ id, status: 'SCHEDULED' });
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
  const mobile = (method: 'get' | 'post', url: string) =>
    request(app.getHttpServer())
      [method](url)
      .set('X-POSE-Client', 'mobile')
      .set('Authorization', 'Bearer mobile-access');

  it('passes a valid request to the database once', async () => {
    const slots = await mobile('get', `${path}/slots?date=2026-12-26`).expect(200);
    expect(slots.body).toEqual({ date: '2026-12-26', slots: [] });
    const moved = await mobile('post', `${path}/reschedule`).send(body).expect(200);
    expect(moved.body).toEqual({ item: { id, status: 'SCHEDULED' } });
    expect(sent).toEqual([
      { name: 'pose_customer_appointment_slots', body: { p_id: id, p_date: '2026-12-26' } },
      {
        name: 'pose_customer_appointment_reschedule',
        body: { p_id: id, p_start: body.start, p_from: body.from },
      },
    ]);
  });

  it('rejects malformed input before reaching the database', async () => {
    for (const query of ['', '?date=2026-02-30', '?date=x', '?date=2026-12-26&start=1'])
      await mobile('get', `${path}/slots${query}`).expect(400);
    for (const input of [
      {},
      { start: body.start },
      { ...body, start: 'tomorrow' },
      { ...body, start: 5 },
      { ...body, sales_id: userId },
    ])
      await mobile('post', `${path}/reschedule`).send(input).expect(400);
    await mobile('post', '/api/customer/appointments/bad/reschedule').send(body).expect(404);
    expect(sent).toEqual([]);
  });

  it('is only for signed-in customers of this site', async () => {
    await request(app.getHttpServer()).get(`${path}/slots?date=2026-12-26`).expect(401);
    await mobile('post', `${path}/reschedule`).set('Origin', 'https://evil.example').send(body).expect(403);
    role = 'Sales';
    await mobile('post', `${path}/reschedule`).send(body).expect(403);
    expect(sent).toEqual([]);
  });

  it.each([
    ['P0002', 'NOT_FOUND', 404, 'NOT_FOUND'],
    ['P0003', 'NOT_RESCHEDULABLE', 409, 'NOT_RESCHEDULABLE'],
    ['40001', 'APPOINTMENT_CHANGED', 409, 'APPOINTMENT_CHANGED'],
    ['23P01', 'APPOINTMENT_OVERLAP', 409, 'APPOINTMENT_OVERLAP'],
    ['22023', 'SALES_NOT_AVAILABLE', 409, 'SALES_NOT_AVAILABLE'],
    ['22023', 'TIME_WINDOW_INVALID', 400, 'TIME_WINDOW_INVALID'],
    ['XX000', 'boom', 503, 'UNAVAILABLE'],
  ])('maps %s %s', async (code, message, status, expected) => {
    failure = { code, message };
    const result = await mobile('post', `${path}/reschedule`).send(body).expect(status);
    expect(result.body.code ?? result.body.error?.code).toBe(expected);
    expect(JSON.stringify(result.body)).not.toContain('boom');
  });
});
