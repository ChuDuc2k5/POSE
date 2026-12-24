import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { consumeAttempt, resetAttempts } from '../src/modules/auth/session.js';

describe('attempt limits', () => {
  it('counts each scope alone and starts again after its window', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    expect(consumeAttempt('window', 'a', 2, 10_000)).toBe(true);
    expect(consumeAttempt('window', 'a', 2, 10_000)).toBe(true);
    expect(consumeAttempt('window', 'a', 2, 10_000)).toBe(false);
    expect(consumeAttempt('other-window', 'a', 2, 10_000)).toBe(true);
    clock.mockReturnValue(1_010_001);
    expect(consumeAttempt('window', 'a', 2, 10_000)).toBe(true);
    clock.mockRestore();
  });

  it('never refuses a new visitor because others filled the list', () => {
    for (let index = 0; index < 10_050; index++) consumeAttempt('signin', `made-up-${index}@test`, 5);
    expect(consumeAttempt('signin', 'real@test', 5)).toBe(true);
    expect(consumeAttempt('ai-ip', '1.2.3.4', 100)).toBe(true);
  }, 30_000);

  it('forgets the failed sign-ins of an email after a successful one', () => {
    for (let index = 0; index < 5; index++) consumeAttempt('signin', 'again@test', 5);
    expect(consumeAttempt('signin', 'again@test', 5)).toBe(false);
    resetAttempts('again@test');
    expect(consumeAttempt('signin', 'again@test', 5)).toBe(true);
  });
});

describe('request bodies and return paths', () => {
  let app: INestApplication;
  let provider: Server;
  const user = {
    id: 'e1000000-0000-4000-8000-000000000001',
    email: 'mobile@test',
    email_confirmed_at: '2026-01-01T00:00:00Z',
  };

  beforeAll(async () => {
    provider = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url?.includes('pose_access_context'))
        return res.end(JSON.stringify({ user_id: user.id, role: 'User', active: true, session_valid: true }));
      return res.end(JSON.stringify(user));
    });
    await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
    Object.assign(process.env, {
      SUPABASE_URL: `http://127.0.0.1:${(provider.address() as AddressInfo).port}`,
      SUPABASE_PUBLISHABLE_KEY: 'test-key',
      FRONTEND_URL: 'http://localhost:3000',
    });
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  });

  it('answers 413 to a body that is too large, announced or not', async () => {
    const big = 'x'.repeat(1024 * 1024 + 10);
    await request(app.getHttpServer())
      .post('/api/auth/signin')
      .set('Origin', 'http://localhost:3000')
      .set('Content-Type', 'application/json')
      .send(big)
      .expect(413);
    const chunked = request(app.getHttpServer())
      .post('/api/auth/signin')
      .set('Origin', 'http://localhost:3000')
      .set('Content-Type', 'application/json')
      .set('Transfer-Encoding', 'chunked');
    for (let index = 0; index < 5; index++) chunked.write('x'.repeat(300_000));
    await chunked.expect(413);
  });

  it('still reads an ordinary body', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/signin')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'not-an-email', password: 'x' })
      .expect(400);
  });

  it.each([
    ['/account/privacy', '/account/privacy'],
    ['/admin/feedback', '/admin/feedback'],
    ['/sales/calls/e1000000-0000-4000-8000-000000000001', '/sales/calls/e1000000-0000-4000-8000-000000000001'],
    ['/tro-ly-ai', '/tro-ly-ai'],
    ['https://evil.test/account', '/'],
    ['//evil.test', '/'],
    ['/account/../../evil', '/'],
    ['/account?next=\\\\evil.test', '/'],
  ])('returns a signed-in visitor from %s to %s', async (next, destination) => {
    const response = await request(app.getHttpServer())
      .get('/auth/refresh')
      .query({ next })
      .set('Cookie', 'pose-access=valid')
      .expect(307);
    expect(new URL(response.headers.location, 'http://localhost:3000').pathname).toBe(destination);
  });
});
