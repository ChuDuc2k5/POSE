import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { isMobileClient, validOrigin, WebRequest } from '../src/common/http.js';

describe('mobile request origin policy', () => {
  beforeEach(() => vi.stubEnv('FRONTEND_URL', 'https://web.example,https://admin.example'));
  afterEach(() => vi.unstubAllEnvs());

  function makeRequest(headers: HeadersInit = {}) {
    return new WebRequest('https://web.example/api/test', { headers });
  }

  it.each([
    [{ Origin: 'https://web.example' }, true],
    [{ Origin: 'https://evil.example' }, false],
    [{ Origin: 'https://evil.example', 'X-POSE-Client': 'mobile' }, false],
    [{}, false],
    [{ 'X-POSE-Client': 'mobile' }, true],
    [{ 'X-POSE-Client': 'MOBILE' }, true],
    [{ 'X-POSE-Client': 'native' }, false],
  ])('evaluates headers %j as %s', (headers, expected) => {
    expect(validOrigin(makeRequest(headers))).toBe(expected);
  });

  it('exports the reusable mobile client predicate', () => {
    expect(isMobileClient(makeRequest({ 'X-POSE-Client': 'MoBiLe' }))).toBe(true);
    expect(isMobileClient(makeRequest({ 'X-POSE-Client': 'native' }))).toBe(false);
  });
});

describe('mobile auth HTTP endpoints', () => {
  let app: INestApplication;
  let provider: Server;
  let role = 'User';
  let active = true;
  let sessionValid = true;
  let confirmed = true;
  let googleEnabled = true;
  let facebookEnabled = true;
  let facebookIdentity = true;
  let facebookEmail = true;
  let pkceRequests: Array<{ code: string; verifier: string }> = [];
  let profileCalls = 0;
  let providerCalls = 0;
  let pkceReject = false;
  let profileStatus = 200;
  let passwordValid = true;
  let refreshValid = true;
  let adminStatus = 200;
  let adminSignOutCalls: Array<{ access: string; scope: string }> = [];
  const origin = 'https://web.example';
  const user = {
    id: '00000000-0000-4000-8000-000000000003',
    aud: 'authenticated',
    email: 'mobile@example.test',
    email_confirmed_at: '2026-10-24T00:00:00Z',
    identities: [],
    user_metadata: { full_name: 'Mobile User' },
    app_metadata: {},
  };
  const session = {
    access_token: 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTQwMDAtODAwMC0wMDAwMDAwMDAwMDMifQ.',
    refresh_token: 'mobile-refresh',
    expires_in: 3600,
    token_type: 'bearer',
    user,
  };

  beforeAll(async () => {
    provider = createServer(async (req, res) => {
      providerCalls++;
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const url = new URL(req.url || '/', 'http://provider.test');
      const input = raw ? JSON.parse(raw) : {};
      const reply = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (url.pathname.endsWith('/settings'))
        return reply(200, { external: { google: googleEnabled, facebook: facebookEnabled } });
      if (url.pathname.endsWith('/token')) {
        if (url.searchParams.get('grant_type') === 'pkce') {
          pkceRequests.push({ code: input.auth_code, verifier: input.code_verifier });
          if (pkceReject) return reply(400, { error: 'invalid_grant' });
          const facebookUser = {
            ...user,
            email: facebookEmail ? user.email : undefined,
            email_confirmed_at: facebookEmail ? user.email_confirmed_at : null,
            identities: facebookIdentity ? [{ provider: 'facebook' }] : [{ provider: 'google' }],
          };
          return reply(200, { ...session, user: facebookUser });
        }
        if (url.searchParams.get('grant_type') === 'password' && !passwordValid)
          return reply(400, { error: 'invalid_grant' });
        if (url.searchParams.get('grant_type') === 'refresh_token' && !refreshValid)
          return reply(400, { error: 'invalid_grant' });
        return reply(200, { ...session, user: confirmed ? user : { ...user, email_confirmed_at: null } });
      }
      if (url.pathname.endsWith('/user')) return reply(200, confirmed ? user : { ...user, email_confirmed_at: null });
      if (url.pathname.endsWith('/pose_access_context'))
        return reply(200, { user_id: user.id, role, active, session_valid: sessionValid });
      if (url.pathname.endsWith('/account_profiles')) {
        profileCalls++;
        return reply(profileStatus, profileStatus === 200 ? [] : { error: 'offline' });
      }
      if (url.pathname.endsWith('/pose_update_profile'))
        return reply(200, { name: input.p_changes?.name || 'Mobile User', avatarPath: null, version: 1 });
      if (url.pathname.endsWith('/logout')) {
        adminSignOutCalls.push({ access: req.headers.authorization?.replace('Bearer ', '') || '', scope: 'local' });
        return reply(adminStatus, adminStatus === 200 ? {} : { error: 'offline' });
      }
      return reply(404, {});
    });
    await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
    const providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
    vi.stubEnv('SUPABASE_URL', providerUrl);
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'fixture-public');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'fixture-secret');
    vi.stubEnv('FRONTEND_URL', origin);
    vi.stubEnv('NODE_ENV', 'production');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
  });

  beforeEach(() => {
    role = 'User';
    active = true;
    sessionValid = true;
    confirmed = true;
    googleEnabled = true;
    facebookEnabled = true;
    facebookIdentity = true;
    facebookEmail = true;
    pkceRequests = [];
    profileCalls = 0;
    providerCalls = 0;
    pkceReject = false;
    profileStatus = 200;
    passwordValid = true;
    refreshValid = true;
    adminStatus = 200;
    adminSignOutCalls = [];
  });

  afterAll(async () => {
    await app?.close();
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
    vi.unstubAllEnvs();
  });

  function mobile(path: string) {
    return request(app.getHttpServer()).post(path).set('X-POSE-Client', 'mobile');
  }

  function mobileFrom(path: string, ip: string) {
    return mobile(path).set('X-Forwarded-For', ip);
  }

  it('signs in with the token response shape and never sets cookies', async () => {
    const result = await mobile('/api/auth/mobile/signin')
      .send({ email: 'mobile-success@example.test', password: 'safe-password' })
      .expect(200);
    expect(result.body).toEqual({
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresIn: session.expires_in,
      role: 'User',
      user: { id: user.id, email: user.email, name: 'Mobile User' },
    });
    expect(result.headers['set-cookie']).toBeUndefined();
  });

  it('rejects bad passwords and unconfirmed email', async () => {
    passwordValid = false;
    await mobile('/api/auth/mobile/signin')
      .send({ email: 'bad-password@example.test', password: 'safe-password' })
      .expect(401);
    passwordValid = true;
    confirmed = false;
    await mobile('/api/auth/mobile/signin')
      .send({ email: 'unconfirmed@example.test', password: 'safe-password' })
      .expect(401);
  });

  it('rejects Admin and inactive accounts and revokes the created session', async () => {
    role = 'Admin';
    await mobile('/api/auth/mobile/signin')
      .send({ email: 'admin-mobile@example.test', password: 'safe-password' })
      .expect(403);
    expect(adminSignOutCalls).toEqual([{ access: session.access_token, scope: 'local' }]);
    role = 'User';
    active = false;
    const inactive = await mobile('/api/auth/mobile/signin')
      .send({ email: 'inactive-mobile@example.test', password: 'safe-password' })
      .expect(403);
    expect(inactive.body.accessToken).toBeUndefined();
  });

  it('rate limits signin after five attempts and rejects invalid mobile origins', async () => {
    passwordValid = false;
    for (let index = 0; index < 5; index++)
      await mobile('/api/auth/mobile/signin')
        .send({ email: 'rate-limit@example.test', password: 'safe-password' })
        .expect(401);
    await mobile('/api/auth/mobile/signin')
      .send({ email: 'rate-limit@example.test', password: 'safe-password' })
      .expect(429);
    await request(app.getHttpServer())
      .post('/api/auth/mobile/signin')
      .send({ email: 'no-header@example.test', password: 'safe-password' })
      .expect(403);
    await mobile('/api/auth/mobile/signin')
      .set('Origin', 'https://evil.example')
      .send({ email: 'foreign-origin@example.test', password: 'safe-password' })
      .expect(403);
  });

  it('supports Google sign-in and rejects missing terms, disabled provider, and Admin', async () => {
    const success = await mobile('/api/auth/mobile/google')
      .send({ idToken: 'google-id', acceptTerms: true })
      .expect(200);
    expect(success.body.accessToken).toBe(session.access_token);
    await mobile('/api/auth/mobile/google').send({ idToken: 'google-id' }).expect(400);
    googleEnabled = false;
    await mobile('/api/auth/mobile/google').send({ idToken: 'google-id', acceptTerms: true }).expect(503);
    googleEnabled = true;
    role = 'Admin';
    await mobile('/api/auth/mobile/google').send({ idToken: 'google-id', acceptTerms: true }).expect(403);
    expect(adminSignOutCalls).toContainEqual({ access: session.access_token, scope: 'local' });
  });

  it('starts Facebook PKCE with server-owned redirect and rejects invalid start input', async () => {
    const challenge = 'A'.repeat(43);
    const result = await mobile('/api/auth/mobile/facebook-start')
      .send({ codeChallenge: challenge, acceptTerms: true })
      .expect(200);
    const url = new URL(result.body.url);
    expect(url.pathname).toBe('/auth/v1/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      provider: 'facebook',
      redirect_to: 'terava://auth-callback',
      code_challenge: challenge,
      code_challenge_method: 's256',
      scopes: 'email public_profile',
    });
    expect(result.headers['set-cookie']).toBeUndefined();
    await mobile('/api/auth/mobile/facebook-start')
      .send({ codeChallenge: challenge, acceptTerms: true, redirectTo: 'https://evil.example' })
      .expect(400);
    await mobile('/api/auth/mobile/facebook-start').send({ codeChallenge: challenge }).expect(400);
    await mobile('/api/auth/mobile/facebook-start').send({ codeChallenge: 'bad', acceptTerms: true }).expect(400);
    facebookEnabled = false;
    await mobile('/api/auth/mobile/facebook-start').send({ codeChallenge: challenge, acceptTerms: true }).expect(503);
  });

  it('exchanges Facebook PKCE, requires Facebook email identity, and revokes failures', async () => {
    const verifier = 'v'.repeat(43);
    const success = await mobile('/api/auth/mobile/facebook')
      .send({ code: 'facebook-code', codeVerifier: verifier })
      .expect(200);
    expect(success.body.accessToken).toBe(session.access_token);
    expect(pkceRequests).toEqual([{ code: 'facebook-code', verifier }]);
    expect(success.headers['set-cookie']).toBeUndefined();

    facebookEmail = false;
    await mobile('/api/auth/mobile/facebook').send({ code: 'missing-email', codeVerifier: verifier }).expect(422);
    expect(profileCalls).toBe(1);
    expect(adminSignOutCalls).toContainEqual({ access: session.access_token, scope: 'local' });

    facebookEmail = true;
    facebookIdentity = false;
    await mobile('/api/auth/mobile/facebook').send({ code: 'wrong-provider', codeVerifier: verifier }).expect(401);
    expect(adminSignOutCalls).toHaveLength(2);
    await mobile('/api/auth/mobile/facebook').send({ code: '', codeVerifier: verifier }).expect(400);
    await mobile('/api/auth/mobile/facebook').send({ code: 'bad', codeVerifier: 'short' }).expect(400);
  });

  it('returns the exact Facebook error when Supabase rejects the code', async () => {
    pkceReject = true;
    const result = await mobile('/api/auth/mobile/facebook')
      .send({ code: 'rejected-code', codeVerifier: 'r'.repeat(43) })
      .expect(401);
    expect(result.body).toEqual({ message: 'Không thể đăng nhập bằng Facebook. Vui lòng thử lại.' });
    expect(profileCalls).toBe(0);
    expect(result.body.accessToken).toBeUndefined();
    expect(result.body.refreshToken).toBeUndefined();
    expect(result.headers['set-cookie']).toBeUndefined();
  });

  it('rejects Facebook Admin and inactive accounts and revokes both sessions', async () => {
    role = 'Admin';
    const admin = await mobile('/api/auth/mobile/facebook')
      .send({ code: 'admin-code', codeVerifier: 'a'.repeat(43) })
      .expect(403);
    expect(admin.body).toEqual({ message: 'Tài khoản quản trị chỉ sử dụng trên web.' });
    expect(admin.headers['set-cookie']).toBeUndefined();
    role = 'User';
    active = false;
    const inactive = await mobile('/api/auth/mobile/facebook')
      .send({ code: 'inactive-code', codeVerifier: 'i'.repeat(43) })
      .expect(403);
    expect(inactive.body).toEqual({ message: 'Tài khoản đã bị vô hiệu hóa hoặc phiên không còn hợp lệ.' });
    expect(inactive.headers['set-cookie']).toBeUndefined();
    expect(adminSignOutCalls).toHaveLength(2);
  });

  it('revokes Facebook sessions when profile lookup fails', async () => {
    profileStatus = 500;
    const result = await mobile('/api/auth/mobile/facebook')
      .send({ code: 'profile-error', codeVerifier: 'p'.repeat(43) })
      .expect(503);
    expect(result.body.accessToken).toBeUndefined();
    expect(result.body.refreshToken).toBeUndefined();
    expect(adminSignOutCalls).toEqual([{ access: session.access_token, scope: 'local' }]);
    expect(result.headers['set-cookie']).toBeUndefined();
  });

  it('returns the Facebook email error code and revokes exactly once', async () => {
    facebookEmail = false;
    const result = await mobile('/api/auth/mobile/facebook')
      .send({ code: 'email-required', codeVerifier: 'e'.repeat(43) })
      .expect(422);
    expect(result.body.code).toBe('FACEBOOK_EMAIL_REQUIRED');
    expect(adminSignOutCalls).toEqual([{ access: session.access_token, scope: 'local' }]);
    expect(profileCalls).toBe(0);
    expect(result.headers['set-cookie']).toBeUndefined();
  });

  it('rate limits Facebook start and exchange independently after 30 attempts', async () => {
    const challenge = 'c'.repeat(43);
    for (let index = 0; index < 30; index++)
      await mobileFrom('/api/auth/mobile/facebook-start', '10.10.0.1')
        .send({ codeChallenge: challenge, acceptTerms: true })
        .expect(200);
    const startLimited = await mobileFrom('/api/auth/mobile/facebook-start', '10.10.0.1')
      .send({ codeChallenge: challenge, acceptTerms: true })
      .expect(429);
    expect(startLimited.body.message).toBe(
      'Bạn đã thử đăng nhập Facebook quá nhiều lần. Vui lòng thử lại sau 15 phút.',
    );
    for (let index = 0; index < 30; index++)
      await mobileFrom('/api/auth/mobile/facebook', '10.10.0.2')
        .send({ code: `rate-${index}`, codeVerifier: 'q'.repeat(43) })
        .expect(200);
    const exchangeLimited = await mobileFrom('/api/auth/mobile/facebook', '10.10.0.2')
      .send({ code: 'rate-limited', codeVerifier: 'q'.repeat(43) })
      .expect(429);
    expect(exchangeLimited.body.message).toBe(startLimited.body.message);
    expect(exchangeLimited.headers['set-cookie']).toBeUndefined();
  });

  it('rejects foreign and missing mobile origins before contacting Supabase', async () => {
    const before = providerCalls;
    for (const path of ['/api/auth/mobile/facebook-start', '/api/auth/mobile/facebook']) {
      const foreign = await request(app.getHttpServer())
        .post(path)
        .set('X-POSE-Client', 'mobile')
        .set('Origin', 'https://evil.example')
        .send(
          path.endsWith('start')
            ? { codeChallenge: 'o'.repeat(43), acceptTerms: true }
            : { code: 'origin', codeVerifier: 'o'.repeat(43) },
        )
        .expect(403);
      expect(foreign.headers['set-cookie']).toBeUndefined();
      const missing = await request(app.getHttpServer())
        .post(path)
        .send(
          path.endsWith('start')
            ? { codeChallenge: 'o'.repeat(43), acceptTerms: true }
            : { code: 'origin', codeVerifier: 'o'.repeat(43) },
        )
        .expect(403);
      expect(missing.headers['set-cookie']).toBeUndefined();
    }
    expect(providerCalls).toBe(before);
  });

  it('keeps concurrent Facebook exchanges paired with their own verifiers', async () => {
    const [first, second] = await Promise.all([
      mobile('/api/auth/mobile/facebook').send({ code: 'concurrent-one', codeVerifier: '1'.repeat(43) }),
      mobile('/api/auth/mobile/facebook').send({ code: 'concurrent-two', codeVerifier: '2'.repeat(43) }),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(pkceRequests).toEqual(
      expect.arrayContaining([
        { code: 'concurrent-one', verifier: '1'.repeat(43) },
        { code: 'concurrent-two', verifier: '2'.repeat(43) },
      ]),
    );
    expect(first.headers['set-cookie']).toBeUndefined();
    expect(second.headers['set-cookie']).toBeUndefined();
  });

  it('refreshes valid sessions and rejects invalid or inactive sessions', async () => {
    const success = await mobile('/api/auth/mobile/refresh').send({ refreshToken: 'refresh-ok' }).expect(200);
    expect(success.body.refreshToken).toBe(session.refresh_token);
    refreshValid = false;
    await mobile('/api/auth/mobile/refresh').send({ refreshToken: 'refresh-bad' }).expect(401);
    refreshValid = true;
    active = false;
    await mobile('/api/auth/mobile/refresh').send({ refreshToken: 'refresh-inactive' }).expect(403);
  });

  it('signs out locally, requires Bearer, and reports revocation failure', async () => {
    const success = await mobile('/api/auth/mobile/signout')
      .set('Authorization', `Bearer ${session.access_token}`)
      .send()
      .expect(200);
    expect(success.headers['set-cookie']).toBeUndefined();
    expect(adminSignOutCalls).toEqual([{ access: session.access_token, scope: 'local' }]);
    await mobile('/api/auth/mobile/signout').send().expect(401);
    adminStatus = 503;
    await mobile('/api/auth/mobile/signout').set('Authorization', `Bearer ${session.access_token}`).send().expect(503);
  });

  it('allows a protected profile mutation with mobile Bearer auth but rejects foreign origins', async () => {
    const body = { name: 'Mobile User', phone: '', notificationsEnabled: true, version: 0 };
    await request(app.getHttpServer())
      .patch('/api/account/profile')
      .set('X-POSE-Client', 'mobile')
      .set('Authorization', 'Bearer mobile-access')
      .send(body)
      .expect(200);
    await request(app.getHttpServer())
      .patch('/api/account/profile')
      .set('X-POSE-Client', 'mobile')
      .set('Origin', 'https://evil.example')
      .set('Authorization', 'Bearer mobile-access')
      .send(body)
      .expect(403);
  });

  it('routes mobile signin separately from the web auth action route', async () => {
    await mobile('/api/auth/mobile/signin')
      .send({ email: 'route-mobile@example.test', password: 'safe-password' })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/auth/signin')
      .set('Origin', origin)
      .send({ email: 'route-web@example.test' })
      .expect(400);
  });
});
