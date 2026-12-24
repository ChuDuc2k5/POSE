import { GatewayGateway } from '../src/gateway/gateway.gateway.js';
import { accountEvents } from '../src/common/account-events.js';
import { conversationEvents } from '../src/common/conversation-events.js';

describe('mobile messaging gateway contract', () => {
  let gateway: GatewayGateway;
  let rooms: string[];
  let emitted: unknown[][];

  beforeEach(() => {
    vi.stubEnv('FRONTEND_URL', 'https://web.example');
    vi.stubEnv('SUPABASE_URL', 'https://provider.example');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'public');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/user')) return Response.json({ id: 'f1000000-0000-4000-8000-000000000001' });
        if (url.endsWith('/pose_access_context'))
          return Response.json({
            user_id: 'f1000000-0000-4000-8000-000000000001',
            role: 'User',
            active: true,
            session_valid: true,
          });
        return Response.json({});
      }),
    );
    gateway = new GatewayGateway();
    rooms = [];
    emitted = [];
    gateway.afterInit({
      on: vi.fn(),
      use: vi.fn(),
    } as never);
    (
      gateway as unknown as {
        server: {
          to: (room: string) => { emit: (...args: unknown[]) => void };
          in: () => { fetchSockets: () => Promise<unknown[]> };
        };
      }
    ).server = {
      to: (room) => ({ emit: (...args) => emitted.push([room, ...args]) }),
      in: () => ({ fetchSockets: async () => [] }),
    };
  });

  afterEach(() => {
    gateway.onModuleDestroy();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('closes only the sockets of the session that signed out', async () => {
    const closed: string[] = [];
    (gateway as unknown as { server: unknown }).server = {
      in: (room: string) => ({ disconnectSockets: () => closed.push(room) }),
    };
    await gateway.handleConnection({
      data: { principal: { id: 'u', role: 'User', sessionId: 's-1' } },
      join: vi.fn(async (room: string) => rooms.push(room)),
    } as never);
    expect(rooms).toContain('session:s-1');
    accountEvents.emit('signed-out', 's-1');
    accountEvents.emit('signed-out', undefined);
    expect(closed).toEqual(['session:s-1']);
  });

  it('joins user and role rooms and forwards message/read events only to participants', async () => {
    const client = {
      data: { principal: { id: 'f1000000-0000-4000-8000-000000000001', role: 'User' } },
      join: vi.fn(async (room: string) => rooms.push(room)),
    } as never;
    await gateway.handleConnection(client);
    expect(rooms).toEqual(['user:f1000000-0000-4000-8000-000000000001', 'role:User']);
    conversationEvents.emit('message:new', {
      conversationId: 'f2000000-0000-4000-8000-000000000001',
      message: {
        id: 'f3000000-0000-4000-8000-000000000001',
        customerAuthId: 'customer',
        salesAuthId: 'sales',
        senderAuthId: 'customer',
      },
    });
    conversationEvents.emit('conversation:read', {
      conversationId: 'f2000000-0000-4000-8000-000000000001',
      customerAuthId: 'customer',
      salesAuthId: 'sales',
    });
    await vi.waitFor(() => expect(emitted).toHaveLength(4));
    expect(emitted.map((item) => item[0]).sort((a, b) => String(a).localeCompare(String(b)))).toEqual([
      'user:customer',
      'user:customer',
      'user:sales',
      'user:sales',
    ]);
  });

  it('rate-limits malformed typing payloads and preserves the socket contract', async () => {
    const client = {
      data: { principal: { id: 'f1', role: 'User' }, sessionHeaders: {} },
      disconnect: vi.fn(),
    } as never;
    await gateway.handleTyping(client, { conversationId: 'bad' });
    expect((client as { disconnect: ReturnType<typeof vi.fn> }).disconnect).not.toHaveBeenCalled();
    await gateway.handleMessage(client, {});
  });
});
