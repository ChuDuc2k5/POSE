import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { AiService } from '../src/modules/ai/ai.service.js';
import { resetCatalogIndex } from '../src/modules/mobile-catalog/catalog-index.js';

describe('mobile Bearer contract', () => {
  let app: INestApplication;
  let provider: Server;
  let role: 'User' | 'Sales' = 'User';
  const userId = '00000000-0000-4000-8000-000000000003';
  const propertyId = '00000000-0000-4000-8000-000000000001';
  const leadId = '00000000-0000-4000-8000-000000000002';
  const appointmentId = '00000000-0000-4000-8000-000000000004';
  const sessionId = '00000000-0000-4000-8000-000000000005';
  const conversationId = '00000000-0000-4000-8000-000000000006';
  const callId = '00000000-0000-4000-8000-000000000007';
  const calls: { kind: string; name: string; token: string | null }[] = [];
  let upcoming: { status: string }[] = [];

  beforeAll(async () => {
    provider = createServer(async (req, res) => {
      for await (const _chunk of req) {
        /* consume request body */
      }
      const url = new URL(req.url || '/', 'http://provider.test');
      const token = req.headers.authorization?.replace(/^Bearer\s+/i, '') || null;
      const reply = (body: unknown, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (url.pathname.endsWith('/user')) {
        calls.push({ kind: 'auth', name: '/auth/v1/user', token });
        return reply({
          id: userId,
          email: 'mobile@example.test',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          user_metadata: {},
          app_metadata: {},
        });
      }
      if (url.pathname.endsWith('/verify'))
        return reply({
          user: { id: userId, phone: '+84911111111', phone_confirmed_at: '2026-01-01T00:00:00Z' },
          session: null,
        });
      if (url.pathname.endsWith('/pose_access_context'))
        return reply({ user_id: userId, role, active: true, session_valid: true });
      if (url.pathname.endsWith('/token'))
        return reply({
          access_token: 'mobile-access',
          refresh_token: 'mobile-refresh',
          expires_in: 3600,
          user: { id: userId },
        });
      if (url.pathname.includes('/auth/v1/user'))
        return reply({ id: userId, email: 'mobile@example.test', email_confirmed_at: '2026-01-01T00:00:00Z' });
      if (url.pathname.includes('/rest/v1/rpc/')) {
        const name = url.pathname.split('/').at(-1)!;
        calls.push({ kind: 'rpc', name, token });
        if (name === 'pose_read_profile' || name === 'pose_update_profile')
          return reply({
            name: 'Mobile user',
            phone: '+84911111111',
            phoneVerified: false,
            notificationsEnabled: true,
            avatarPath: null,
            version: 1,
            updatedAt: null,
          });
        if (name === 'pose_customer_appointments') return reply({ items: upcoming });
        if (name === 'pose_mobile_conversation_create') return reply({ id: conversationId });
        if (name === 'pose_mobile_conversation_message') return reply({ id: sessionId, kind: 'text', body: 'Hello' });
        return reply({});
      }
      if (url.pathname.includes('/rest/v1/')) {
        const table = url.pathname.split('/').at(-1)!;
        calls.push({ kind: 'table', name: table, token });
        if (table === 'calls') return reply([{ id: callId, lead_id: null }]);
        return reply(
          table === 'property_public_catalog' || table === 'property_products'
            ? [
                {
                  id: propertyId,
                  name: 'Property',
                  publication: 'Published',
                  location: 'Quan 1',
                  property_type: 'Apartment',
                  transaction_type: 'Sale',
                  price: 100,
                  area: 50,
                },
              ]
            : [],
        );
      }
      if (url.pathname.includes('/storage/v1/')) {
        calls.push({ kind: 'storage', name: url.pathname, token });
        return reply(
          url.pathname.includes('/sign/') ? { signedURL: 'https://provider.test/signed' } : { Key: 'uploaded' },
        );
      }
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
  it('refuses another booking once a customer has fifteen open visits', async () => {
    const book = () => {
      calls.length = 0;
      return request(app.getHttpServer())
        .post('/api/ai/appointments')
        .set('X-Pose-Client', 'mobile')
        .set('Authorization', 'Bearer mobile-access')
        .send({
          property_id: propertyId,
          start: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
          request_key: appointmentId,
        });
    };
    const open = { status: 'SCHEDULED' };
    upcoming = [...Array(14).fill(open), ...Array(10).fill({ status: 'CANCELLED' })];
    await book().expect(200);
    upcoming = Array(15).fill(open);
    const refused = await book().expect(429);
    expect(refused.body.code).toBe('BOOKING_LIMIT');
    expect(calls.map((call) => call.name)).not.toContain('pose_ai_create_appointment');
    upcoming = [];
  });
  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
    vi.unstubAllEnvs();
  });

  type Endpoint = {
    method: 'get' | 'post' | 'put' | 'patch' | 'delete';
    path: string;
    body?: unknown;
    expected: number;
    call?: string;
    multipart?: 'avatar' | 'image';
    token?: string | null;
  };
  const userEndpoints: Endpoint[] = [
    { method: 'get', path: '/api/account/profile', expected: 200, call: 'pose_read_profile' },
    { method: 'get', path: '/api/catalog/projects', expected: 200, call: 'property_projects', token: 'fixture-public' },
    {
      method: 'get',
      path: '/api/catalog/properties',
      expected: 200,
      call: 'property_products',
      token: 'fixture-public',
    },
    {
      method: 'get',
      path: '/api/catalog/search?q=prop',
      expected: 200,
      call: 'pose_search_properties',
      token: 'fixture-public',
    },
    { method: 'get', path: '/api/customer/favorites', expected: 200, call: 'pose_read_favorites' },
    { method: 'get', path: '/api/customer/inquiries', expected: 200, call: 'pose_read_inquiries' },
    { method: 'get', path: '/api/notifications', expected: 200, call: 'pose_mobile_notifications' },
    { method: 'get', path: '/api/customer/appointments', expected: 200, call: 'pose_customer_appointments' },
    { method: 'get', path: '/api/ai/sessions', expected: 200, call: 'pose_ai_list_sessions' },
    {
      method: 'get',
      path: `/api/ai/appointments/options?property_id=${propertyId}`,
      expected: 200,
      call: 'pose_ai_appointment_options',
    },
    { method: 'get', path: `/api/ai/sessions/${sessionId}`, expected: 200, call: 'pose_ai_read_session' },
    {
      method: 'post',
      path: '/api/notifications/read-all',
      body: {},
      expected: 200,
      call: 'pose_mobile_notification_read_all',
    },
    {
      method: 'post',
      path: '/api/notifications/devices',
      body: { token: 'abcdefghijklmnopqrstuv', platform: 'android' },
      expected: 200,
      call: 'pose_mobile_notification_device',
    },
    {
      method: 'post',
      path: `/api/customer/appointments/${appointmentId}/cancel`,
      body: { reason: '' },
      expected: 200,
      call: 'pose_customer_appointment_cancel',
    },
    {
      method: 'post',
      path: '/api/ai/handoff',
      body: { session_id: sessionId, summary: 'Need advice', request_key: appointmentId },
      expected: 200,
      call: 'pose_ai_request_handoff',
    },
    {
      method: 'post',
      path: '/api/ai/appointments',
      body: {
        property_id: propertyId,
        start: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
        request_key: appointmentId,
      },
      expected: 200,
      call: 'pose_ai_create_appointment',
    },
    {
      method: 'post',
      path: '/api/ai/chat/stream',
      body: { message: 'Cảm ơn', store_transcript: false },
      expected: 200,
    },
    {
      method: 'patch',
      path: '/api/account/profile',
      body: { name: 'Mobile user', phone: '+84911111111', notificationsEnabled: true, version: 1 },
      expected: 200,
      call: 'pose_update_profile',
    },
    {
      method: 'post',
      path: '/api/account/phone/send',
      body: { phone: '+84911111111' },
      expected: 200,
      call: '/auth/v1/user',
    },
    {
      method: 'post',
      path: '/api/account/phone/verify',
      body: { token: '123456' },
      expected: 200,
      call: 'pose_record_phone_verification',
    },
    { method: 'post', path: '/api/account/avatar', expected: 200, call: 'pose_update_profile', multipart: 'avatar' },
    { method: 'get', path: '/api/account/contact-consents', expected: 200, call: 'pose_read_my_contact_consents' },
    {
      method: 'post',
      path: '/api/account/contact-consents',
      body: { purpose: 'Call', granted: true },
      expected: 200,
      call: 'pose_set_my_contact_consent',
    },
    { method: 'get', path: '/api/account/lead-behavior', expected: 200, call: 'pose_lead_behavior_preference' },
    {
      method: 'put',
      path: '/api/account/lead-behavior',
      body: { enabled: true },
      expected: 200,
      call: 'pose_lead_behavior_preference',
    },
    { method: 'get', path: '/api/account/marketing-email', expected: 200, call: 'pose_marketing_email_preference' },
    {
      method: 'put',
      path: '/api/account/marketing-email',
      body: { enabled: true },
      expected: 200,
      call: 'pose_marketing_email_preference',
    },
    {
      method: 'get',
      path: `/api/customer/favorites/status?ids=${propertyId}`,
      expected: 200,
      call: 'customer_property_favorites',
    },
    {
      method: 'put',
      path: `/api/customer/favorites/${propertyId}`,
      expected: 200,
      call: 'pose_set_favorite',
    },
    { method: 'delete', path: `/api/customer/favorites/${propertyId}`, expected: 200, call: 'pose_set_favorite' },
    {
      method: 'get',
      path: `/api/customer/appointments/${appointmentId}`,
      expected: 200,
      call: 'pose_customer_appointment_detail',
    },
    {
      method: 'post',
      path: `/api/ai/actions/${sessionId}/confirm`,
      body: {},
      expected: 200,
      call: 'pose_ai_decide_pending',
    },
    {
      method: 'post',
      path: `/api/ai/actions/${sessionId}/cancel`,
      body: {},
      expected: 200,
      call: 'pose_ai_decide_pending',
    },
    { method: 'delete', path: `/api/ai/sessions/${sessionId}`, expected: 200, call: 'pose_ai_delete_session' },
    {
      method: 'get',
      path: `/api/mobile/appointments/slots?property_id=${propertyId}&date=${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.now() + 24 * 60 * 60 * 1000))}`,
      expected: 200,
      call: 'pose_ai_appointment_options',
    },
    { method: 'get', path: '/api/conversations', expected: 200, call: 'pose_mobile_conversations' },
    {
      method: 'get',
      path: '/api/conversations/unread-count',
      expected: 200,
      call: 'pose_mobile_conversations_unread_count',
    },
    {
      method: 'post',
      path: '/api/conversations',
      body: { propertyId },
      expected: 200,
      call: 'pose_mobile_conversation_create',
    },
    {
      method: 'get',
      path: `/api/conversations/${conversationId}/messages`,
      expected: 200,
      call: 'pose_mobile_conversation_messages',
    },
    {
      method: 'post',
      path: `/api/conversations/${conversationId}/messages`,
      body: { clientId: sessionId, kind: 'text', body: 'Hello' },
      expected: 200,
      call: 'pose_mobile_conversation_message',
    },
    {
      method: 'post',
      path: `/api/conversations/${conversationId}/images`,
      expected: 200,
      call: 'pose_mobile_conversation_image',
      multipart: 'image',
    },
    {
      method: 'post',
      path: `/api/conversations/${conversationId}/read`,
      body: {},
      expected: 200,
      call: 'pose_mobile_conversation_read',
    },
    {
      method: 'post',
      path: `/api/notifications/${sessionId}/read`,
      body: {},
      expected: 200,
      call: 'pose_mobile_notification_read',
    },
    {
      method: 'delete',
      path: `/api/notifications/${sessionId}`,
      expected: 200,
      call: 'pose_mobile_notification_delete',
    },
    {
      method: 'delete',
      path: '/api/notifications/devices/abcdefghijklmnopqrstuv',
      expected: 200,
      call: 'pose_mobile_notification_device_delete',
    },
    { method: 'get', path: '/api/notifications?kind=message', expected: 200, call: 'pose_mobile_notifications' },
    {
      method: 'get',
      path: '/api/mobile/catalog/home',
      expected: 200,
      call: 'property_public_catalog',
      token: 'fixture-public',
    },
    {
      method: 'get',
      path: '/api/mobile/catalog/suggest?q=prop',
      expected: 200,
      call: 'property_public_catalog',
      token: 'fixture-public',
    },
    {
      method: 'get',
      path: '/api/mobile/catalog/search?q=prop',
      expected: 200,
      call: 'property_public_catalog',
      token: 'fixture-public',
    },
    {
      method: 'get',
      path: `/api/mobile/catalog/properties/${propertyId}`,
      expected: 200,
      call: 'property_public_catalog',
      token: 'fixture-public',
    },
    {
      method: 'get',
      path: `/api/properties/${propertyId}/similar`,
      expected: 200,
      call: 'pose_similar_properties',
      token: 'fixture-public',
    },
    {
      method: 'post',
      path: `/api/catalog/properties/${propertyId}/view`,
      body: {},
      expected: 200,
      call: 'pose_record_property_view',
    },
  ];
  const salesEndpoints: Endpoint[] = [
    { method: 'get', path: '/api/sales/options', expected: 200, call: 'pose_sales_options' },
    { method: 'get', path: '/api/sales/activities', expected: 200, call: 'pose_sales_activities' },
    { method: 'get', path: '/api/sales/leads', expected: 200, call: 'pose_sales_leads' },
    { method: 'get', path: '/api/sales/appointments', expected: 200, call: 'pose_sales_appointments' },
    { method: 'get', path: '/api/sales/properties', expected: 200, call: 'pose_sales_properties' },
    { method: 'get', path: '/api/sales/summary', expected: 200, call: 'pose_sales_summary' },
    { method: 'get', path: '/api/notifications', expected: 200, call: 'pose_mobile_notifications' },
    { method: 'get', path: '/api/appointments', expected: 200, call: 'pose_appointment_list' },
    {
      method: 'post',
      path: '/api/notifications/read-all',
      body: {},
      expected: 200,
      call: 'pose_mobile_notification_read_all',
    },
    {
      method: 'post',
      path: '/api/appointments',
      body: {
        data: {
          lead_id: leadId,
          request_key: sessionId,
          title: 'Meeting',
          channel: 'Phone',
          location: '',
          notes: '',
          property_id: null,
          starts_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
          ends_at: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
        },
      },
      expected: 200,
      call: 'pose_appointment_mutate',
    },
    {
      method: 'patch',
      path: `/api/sales/leads/${leadId}`,
      body: {
        version: 1,
        action: 'activity_create',
        data: {
          occurred_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
          channel: 'Phone',
          content: 'Call',
          feedback: '',
          property_ids: [],
          request_key: sessionId,
        },
      },
      expected: 200,
      call: 'pose_sales_mutate',
    },
    { method: 'get', path: `/api/sales/leads/${leadId}`, expected: 200, call: 'pose_sales_detail' },
    { method: 'get', path: `/api/sales/properties/${propertyId}`, expected: 200, call: 'pose_sales_property' },
    { method: 'get', path: '/api/sales/availability', expected: 200, call: 'pose_sales_availability' },
    {
      method: 'put',
      path: '/api/sales/availability',
      body: { accepting: true },
      expected: 200,
      call: 'pose_sales_availability_update',
    },
    { method: 'get', path: `/api/appointments/${appointmentId}`, expected: 200, call: 'pose_appointment_detail' },
    {
      method: 'patch',
      path: `/api/appointments/${appointmentId}`,
      body: {
        action: 'edit',
        version: 1,
        data: { title: 'Meeting', channel: 'Phone', location: '', notes: '', property_id: null },
      },
      expected: 200,
      call: 'pose_appointment_mutate',
    },
    { method: 'get', path: '/api/calls', expected: 200, call: 'calls' },
    { method: 'get', path: `/api/calls/${callId}`, expected: 200, call: 'calls' },
    { method: 'get', path: `/api/calls/${callId}/transcript`, expected: 200, call: 'pose_call_evidence' },
    { method: 'get', path: '/api/reports/leads', expected: 200, call: 'pose_report_leads' },
    { method: 'get', path: '/api/reports/options', expected: 200, call: 'pose_report_options' },
    { method: 'get', path: '/api/conversations', expected: 200, call: 'pose_mobile_conversations' },
    {
      method: 'get',
      path: `/api/conversations/${conversationId}/messages`,
      expected: 200,
      call: 'pose_mobile_conversation_messages',
    },
    { method: 'get', path: '/api/account/profile', expected: 200, call: 'pose_read_profile' },
  ];

  async function exercise(subjectRole: 'User' | 'Sales', endpoint: Endpoint) {
    role = subjectRole;
    calls.length = 0;
    if (endpoint.path.includes('/mobile/catalog/')) resetCatalogIndex();
    const builder = request(app.getHttpServer())
      [endpoint.method](endpoint.path)
      .set('X-POSE-Client', 'mobile')
      .set('Authorization', 'Bearer mobile-access');
    if (endpoint.multipart === 'avatar') {
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      );
      builder.field('version', '1').attach('file', png, { filename: 'avatar.png', contentType: 'image/png' });
    } else if (endpoint.multipart === 'image')
      builder
        .field('clientId', sessionId)
        .attach('file', Buffer.from('89504e470d0a1a0a', 'hex'), { filename: 'image.png', contentType: 'image/png' });
    else builder.send(endpoint.body);
    const result = await builder;
    expect(result.status).toBe(endpoint.expected);
    expect(result.headers['set-cookie']).toBeUndefined();
    if (endpoint.path === '/api/ai/chat/stream') {
      expect(result.headers['content-type']).toMatch(/^text\/event-stream\b/);
      expect(result.text).toContain('data:');
    }
    if (endpoint.call)
      expect(
        calls.some(
          (call) =>
            call.name === endpoint.call &&
            call.token === (endpoint.token === undefined ? 'mobile-access' : endpoint.token),
        ),
      ).toBe(true);
  }

  for (const endpoint of userEndpoints)
    it(`User mobile ${endpoint.method.toUpperCase()} ${endpoint.path}`, () => exercise('User', endpoint));
  for (const endpoint of salesEndpoints)
    it(`Sales mobile ${endpoint.method.toUpperCase()} ${endpoint.path}`, () => exercise('Sales', endpoint));

  it('enforces role, client, and authentication boundaries with exact statuses', async () => {
    role = 'User';
    expect(
      (
        await request(app.getHttpServer())
          .post('/api/leads/recheck')
          .set('X-POSE-Client', 'mobile')
          .set('Authorization', 'Bearer mobile-access')
          .send({})
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .get('/api/sales/leads')
          .set('X-POSE-Client', 'mobile')
          .set('Authorization', 'Bearer mobile-access')
      ).status,
    ).toBe(403);
    role = 'Sales';
    expect(
      (
        await request(app.getHttpServer())
          .post('/api/leads/recheck')
          .set('X-POSE-Client', 'mobile')
          .set('Authorization', 'Bearer mobile-access')
          .send({})
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .get('/api/customer/favorites')
          .set('X-POSE-Client', 'mobile')
          .set('Authorization', 'Bearer mobile-access')
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .put(`/api/customer/favorites/${propertyId}`)
          .set('X-POSE-Client', 'mobile')
          .set('Authorization', 'Bearer mobile-access')
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .post('/api/notifications/read-all')
          .set('Authorization', 'Bearer mobile-access')
          .send({})
      ).status,
    ).toBe(403);
    expect(
      (await request(app.getHttpServer()).post('/api/notifications/read-all').set('X-POSE-Client', 'mobile').send({}))
        .status,
    ).toBe(401);
  });

  it('rejects a foreign Origin on mobile mutations', async () => {
    for (const [method, path] of [
      ['post', '/api/notifications/read-all'],
      ['post', `/api/customer/appointments/${appointmentId}/cancel`],
      ['patch', `/api/sales/leads/${leadId}`],
    ] as const) {
      role = method === 'patch' ? 'Sales' : 'User';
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
