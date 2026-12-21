import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { GatewayGateway } from '../src/gateway/gateway.gateway.js';

describe('mobile messaging HTTP contract', () => {
  let app: INestApplication;
  let provider: Server;
  let role = 'User';
  let rpcError: { code: string; message: string } | null = null;
  let availabilityError: { code: string; message: string } | null = null;
  let notificationUpdates: string[] = [];

  beforeAll(async () => {
    provider = createServer((req, res) => {
      const path = new URL(req.url || '/', 'http://provider.test').pathname;
      const reply = (body: unknown, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (path.includes('/rest/v1/notifications')) {
        notificationUpdates.push(req.url || '');
        return reply([]);
      }
      if (path.includes('/storage/v1/object/sign/')) return reply({ signedURL: 'https://signed.test/image' });
      if (path.includes('/storage/v1/object/')) return reply({ Key: 'conversation/image.webp' });
      if (path.endsWith('/user'))
        return reply({
          id: 'e1000000-0000-4000-8000-000000000001',
          email: 'mobile@test',
          email_confirmed_at: '2026-01-01T00:00:00Z',
        });
      if (path.endsWith('/pose_access_context'))
        return reply({ user_id: 'e1000000-0000-4000-8000-000000000001', role, active: true, session_valid: true });
      if (path.includes('/rpc/pose_sales_availability_update'))
        return availabilityError
          ? reply(availabilityError, 400)
          : reply({ accepting: true, pausedUntil: null, reason: null });
      if (path.includes('/rpc/pose_sales_availability'))
        return reply({ accepting: true, pausedUntil: null, reason: null });
      if (path.includes('/rpc/pose_mobile_conversations')) return reply({ items: [], nextCursor: null });
      if (path.includes('/rpc/pose_mobile_conversations_unread_count')) return reply({ total: 0 });
      if (path.includes('/rpc/pose_mobile_conversation_create'))
        return rpcError ? reply(rpcError, 409) : reply({ id: 'e2000000-0000-4000-8000-000000000001' });
      if (path.includes('/rpc/pose_mobile_conversation_messages')) return reply({ items: [], nextCursor: null });
      if (path.includes('/rpc/pose_mobile_conversation_message'))
        return reply({
          id: 'e3000000-0000-4000-8000-000000000001',
          conversationId: 'e2000000-0000-4000-8000-000000000001',
          kind: 'text',
          body: 'Hello',
          createdAt: '2026-01-01T00:00:00Z',
          mine: true,
          customerAuthId: 'e1000000-0000-4000-8000-000000000001',
          salesAuthId: 'e1000000-0000-4000-8000-000000000002',
          senderAuthId: 'e1000000-0000-4000-8000-000000000001',
        });
      if (path.includes('/rpc/pose_mobile_conversation_read'))
        return reply({
          conversationId: 'e2000000-0000-4000-8000-000000000001',
          readerRole: 'User',
          readAt: '2026-01-01T00:00:00Z',
          customerAuthId: 'e1000000-0000-4000-8000-000000000001',
          salesAuthId: 'e1000000-0000-4000-8000-000000000002',
        });
      if (path.includes('/rpc/pose_mobile_conversation_image'))
        return reply({
          id: 'e3000000-0000-4000-8000-000000000002',
          conversationId: 'e2000000-0000-4000-8000-000000000001',
          kind: 'image',
          createdAt: '2026-01-01T00:00:00Z',
          mine: true,
          customerAuthId: 'e1000000-0000-4000-8000-000000000001',
          salesAuthId: 'e1000000-0000-4000-8000-000000000002',
          senderAuthId: 'e1000000-0000-4000-8000-000000000001',
          attachmentPath: 'e2000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000002.webp',
        });
      return reply({});
    });
    await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
    vi.stubEnv('SUPABASE_URL', `http://127.0.0.1:${(provider.address() as AddressInfo).port}`);
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'fixture-public');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'fixture-secret');
    vi.stubEnv('SUPABASE_STORAGE_SECRET_KEY', 'fixture-storage-secret');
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

  const mobile = (method: 'get' | 'post' | 'put', path: string) =>
    request(app.getHttpServer())
      [method](path)
      .set('X-POSE-Client', 'mobile')
      .set('Authorization', 'Bearer mobile-access');

  it('returns list, unread, message history, and create shapes without cookies', async () => {
    role = 'User';
    await mobile('get', '/api/conversations').expect(200);
    await mobile('get', '/api/conversations/unread-count').expect(200);
    await mobile('get', '/api/conversations/e2000000-0000-4000-8000-000000000001/messages').expect(200);
    const response = await mobile('post', '/api/conversations').send({ propertyId: 'bad' }).expect(400);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('enforces roles, origin checks, UUID/query validation, and maps no-sales to 409', async () => {
    role = 'Admin';
    await mobile('get', '/api/conversations').expect(403);
    role = 'User';
    await mobile('get', '/api/conversations?limit=0').expect(400);
    await mobile('get', '/api/conversations/not-a-uuid/messages').expect(400);
    await mobile('post', '/api/conversations').set('Origin', 'https://evil.example').send({}).expect(403);
    rpcError = { code: 'P0003', message: 'NO_SALES' };
    await mobile('post', '/api/conversations').send({}).expect(409);
    rpcError = null;
  });

  it('allows only Sales to read and update availability and requires the mobile client marker', async () => {
    role = 'Sales';
    await mobile('get', '/api/sales/availability').expect(200);
    await mobile('put', '/api/sales/availability').send({ accepting: true }).expect(200);
    availabilityError = { code: '22023', message: 'INVALID_INPUT' };
    await mobile('put', '/api/sales/availability')
      .send({ accepting: false, pausedUntil: '2020-01-01T00:00:00Z' })
      .expect(400);
    await mobile('put', '/api/sales/availability')
      .send({ accepting: false, pausedUntil: '2099-01-01T00:00:00Z' })
      .expect(400);
    availabilityError = null;
    role = 'User';
    await mobile('get', '/api/sales/availability').expect(403);
    role = 'Admin';
    await mobile('put', '/api/sales/availability').send({ accepting: true }).expect(403);
    role = 'Sales';
    await request(app.getHttpServer())
      .put('/api/sales/availability')
      .set('Authorization', 'Bearer mobile-access')
      .send({ accepting: true })
      .expect(403);
  });

  it('wires HTTP message, image, and read RPCs through the gateway with recipient-safe payloads', async () => {
    const gateway = new GatewayGateway();
    const emitted: Array<{ room: string; event: string; payload: Record<string, unknown> }> = [];
    const online = new Set(['e1000000-0000-4000-8000-000000000001']);
    const fakeServer = {
      on: vi.fn(),
      use: vi.fn(),
      to: (room: string) => ({
        emit: (event: string, payload: Record<string, unknown>) => emitted.push({ room, event, payload }),
      }),
      in: (room: string) => ({ fetchSockets: async () => (online.has(room.slice(5)) ? [{}] : []) }),
    };
    gateway.afterInit(fakeServer as never);
    (gateway as unknown as { server: typeof fakeServer }).server = fakeServer;
    role = 'User';
    const message = await mobile('post', '/api/conversations/e2000000-0000-4000-8000-000000000001/messages')
      .send({ clientId: 'e4000000-0000-4000-8000-000000000001', kind: 'text', body: 'Hello' })
      .expect(200);
    await vi.waitFor(() => expect(emitted.filter((item) => item.event === 'message:new')).toHaveLength(2));
    const messageEvents = emitted.filter((item) => item.event === 'message:new');
    expect(messageEvents.find((item) => item.room.endsWith('0001'))?.payload.message).toMatchObject({ mine: true });
    expect(messageEvents.find((item) => item.room.endsWith('0002'))?.payload.message).toMatchObject({ mine: false });
    expect(messageEvents[0].payload.message).not.toHaveProperty('customerAuthId');
    expect(messageEvents[0].payload.message).not.toHaveProperty('attachmentPath');
    expect(notificationUpdates.some((url) => url.includes('push_status=eq.Pending'))).toBe(false);
    online.add('e1000000-0000-4000-8000-000000000002');
    await mobile('post', '/api/conversations/e2000000-0000-4000-8000-000000000001/messages').send({
      clientId: 'e4000000-0000-4000-8000-000000000002',
      kind: 'text',
      body: 'Hello again',
    });
    await vi.waitFor(() =>
      expect(notificationUpdates.some((url) => url.includes('push_status=eq.Pending'))).toBe(true),
    );
    await mobile('post', '/api/conversations/e2000000-0000-4000-8000-000000000001/read').expect(200);
    await vi.waitFor(() => expect(emitted.filter((item) => item.event === 'conversation:read')).toHaveLength(2));
    expect(emitted.find((item) => item.event === 'conversation:read')?.payload).toEqual({
      conversationId: 'e2000000-0000-4000-8000-000000000001',
      readerRole: 'User',
      readAt: '2026-01-01T00:00:00Z',
    });
    await mobile('post', '/api/conversations/e2000000-0000-4000-8000-000000000001/images')
      .field('clientId', 'e4000000-0000-4000-8000-000000000003')
      .attach('file', Buffer.from('RIFFxxxxWEBP'), { filename: 'image.webp', contentType: 'image/webp' })
      .expect(200);
    await vi.waitFor(() => expect(emitted.filter((item) => item.event === 'message:new')).toHaveLength(6));
    expect(emitted.filter((item) => item.event === 'message:new')[4].payload.message.url).toEqual(
      expect.stringContaining('signed.test/image'),
    );
    gateway.onModuleDestroy();
    expect(message.body).toMatchObject({ kind: 'text' });
  });
});
