import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { resetAttempts } from '../src/modules/auth/session.js';

const path = '/api/account/deletion';
let person = 0;

describe('account deletion HTTP contract', () => {
  let app: INestApplication;
  let provider: Server;
  let userId = '';
  let role = 'User';
  let providers: string[] = ['email'];
  let password: 'right' | 'wrong' | 'down' = 'right';
  let fail = '';
  let calls: { path: string; body: any; auth: string }[] = [];

  beforeAll(async () => {
    provider = createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const url = new URL(req.url || '/', 'http://provider.test').pathname;
      const reply = (value: unknown, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(value));
      };
      const user = {
        id: userId,
        email: 'person@test',
        email_confirmed_at: '2026-01-01T00:00:00Z',
        app_metadata: { providers },
      };
      if (url === '/auth/v1/user') return reply(user);
      if (url.endsWith('/pose_access_context'))
        return reply({ user_id: userId, role, active: true, session_valid: true });
      calls.push({
        path: `${req.method} ${url.replace(userId, ':id')}`,
        body: raw ? JSON.parse(raw) : null,
        auth: `${req.headers.authorization} ${req.headers.apikey}`,
      });
      if (url === '/auth/v1/token') {
        if (password === 'down') return reply({ message: 'down' }, 500);
        if (password === 'wrong') return reply({ error_code: 'invalid_credentials', msg: 'x' }, 400);
        return reply({ access_token: 'second', refresh_token: 'r', expires_in: 3600, token_type: 'bearer', user });
      }
      if (fail && url.includes(fail)) return reply({ message: 'secret detail', code: 'XX000' }, 500);
      if (url.endsWith('/pose_system_erase_customer_account'))
        return reply({ avatars: ['a/me.png'], images: ['t/1.jpg'], recordings: [] });
      return reply(url.startsWith('/storage') ? [] : {});
    });
    await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
    vi.stubEnv('SUPABASE_URL', `http://127.0.0.1:${(provider.address() as AddressInfo).port}`);
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'fixture-public');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'fixture-secret');
    vi.stubEnv('SUPABASE_STORAGE_SECRET_KEY', 'fixture-storage');
    vi.stubEnv('FRONTEND_URL', 'https://web.example');
    vi.stubEnv('NODE_ENV', 'test');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
  });
  beforeEach(() => {
    userId = `00000000-0000-4000-8000-${String(++person).padStart(12, '0')}`;
    role = 'User';
    providers = ['email'];
    password = 'right';
    fail = '';
    calls = [];
    for (const visitor of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) resetAttempts('person@test', visitor);
  });
  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
    vi.unstubAllEnvs();
  });
  const mobile = (method: 'get' | 'post') =>
    request(app.getHttpServer())
      [method](path)
      .set('X-POSE-Client', 'mobile')
      .set('Authorization', 'Bearer mobile-access');
  const steps = () => calls.map((call) => call.path);

  it('checks the password, erases data, removes files, then removes the sign-in', async () => {
    expect((await mobile('get').expect(200)).body).toEqual({ requiresPassword: true });
    const result = await mobile('post').send({ confirm: true, password: 'Correct-1' }).expect(200);
    expect(result.body.message).toBe('Đã xoá tài khoản.');
    expect(steps()).toEqual([
      'POST /auth/v1/token',
      'POST /auth/v1/logout',
      'POST /rest/v1/rpc/pose_system_erase_customer_account',
      'DELETE /storage/v1/object/account-avatars',
      'DELETE /storage/v1/object/conversation-images',
      'DELETE /auth/v1/admin/users/:id',
    ]);
    expect(calls[2].body).toEqual({ p_user: userId });
    expect(calls[2].auth).toContain('fixture-secret');
    expect(calls[5].body).toEqual({ should_soft_delete: true });
  });

  it('needs no password for Google or Facebook accounts, only the confirmation', async () => {
    providers = ['google'];
    expect((await mobile('get').expect(200)).body).toEqual({ requiresPassword: false });
    await mobile('post').send({}).expect(400);
    expect(calls).toEqual([]);
    await mobile('post').send({ confirm: true }).expect(200);
    expect(steps()).not.toContain('POST /auth/v1/token');
    expect(steps()).toContain('DELETE /auth/v1/admin/users/:id');
  });

  it('deletes nothing when the password is missing, wrong or cannot be checked', async () => {
    const missing = await mobile('post').send({ confirm: true }).expect(400);
    expect(missing.body.code).toBe('PASSWORD_REQUIRED');
    password = 'wrong';
    const wrong = await mobile('post').send({ confirm: true, password: 'x' }).expect(400);
    expect(wrong.body.code).toBe('PASSWORD_WRONG');
    password = 'down';
    await mobile('post').send({ confirm: true, password: 'x' }).expect(503);
    expect(steps().every((step) => step === 'POST /auth/v1/token')).toBe(true);
  });

  it('stops guessing after five tries', async () => {
    password = 'wrong';
    for (let i = 0; i < 5; i++) await mobile('post').send({ confirm: true, password: 'x' }).expect(400);
    await mobile('post').send({ confirm: true, password: 'x' }).expect(429);
  });

  it('refuses staff, visitors, other sites and unknown fields', async () => {
    role = 'Sales';
    await mobile('post').send({ confirm: true, password: 'x' }).expect(403);
    await mobile('get').expect(403);
    role = 'User';
    await request(app.getHttpServer()).get(path).expect(401);
    await mobile('post').set('Origin', 'https://evil.example').send({ confirm: true }).expect(403);
    await mobile('post').send({ confirm: true, password: 'x', user: 'other' }).expect(400);
    await mobile('post').send({ confirm: 'yes', password: 'x' }).expect(400);
    expect(calls).toEqual([]);
  });

  it('keeps the sign-in when erasing fails, so it can be tried again', async () => {
    fail = 'pose_system_erase';
    const result = await mobile('post').send({ confirm: true, password: 'x' }).expect(503);
    expect(JSON.stringify(result.body)).not.toContain('secret detail');
    expect(steps()).not.toContain('DELETE /auth/v1/admin/users/:id');
  });

  it('still finishes when a file cannot be removed, and reports a sign-in that stays', async () => {
    fail = '/storage/';
    await mobile('post').send({ confirm: true, password: 'x' }).expect(200);
    fail = '/admin/users';
    await mobile('post').send({ confirm: true, password: 'x' }).expect(503);
  });
});
