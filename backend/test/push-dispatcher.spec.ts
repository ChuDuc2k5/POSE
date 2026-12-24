import { Logger } from '@nestjs/common';

const rpc = vi.fn();
const removeEq = vi.fn(async () => ({}));
const send = vi.fn();

vi.mock('../src/modules/supabase/supabase.service.js', () => ({
  systemClient: () => ({ rpc, from: () => ({ delete: () => ({ eq: removeEq }) }) }),
}));
vi.mock('firebase-admin/app', () => ({
  getApps: () => [],
  initializeApp: vi.fn(),
  cert: (value: unknown) => value,
}));
vi.mock('firebase-admin/messaging', () => ({ getMessaging: () => ({ send }) }));

import { conversationEvents } from '../src/common/conversation-events.js';
import { NotificationsDispatcher } from '../src/modules/notifications/notifications.dispatcher.js';
import { QueueStatus } from '../src/modules/queue/queue.module.js';

const token = 'device-token-abcdefghijkl';
const row = (extra: Record<string, unknown> = {}) => ({
  id: '10000000-0000-4000-8000-000000000001',
  kind: 'message',
  title: 'Trần Hoàng',
  body: 'Thứ Bảy 9:30 nhé.',
  data: { screen: 'conversation', id: 'c1' },
  created_at: '2026-12-24T07:00:00.5+00:00',
  image_id: null,
  devices: [{ token, platform: 'ios' }],
  ...extra,
});
const claims = () => rpc.mock.calls.filter(([name]) => name === 'pose_system_notification_claim').length;

describe('push dispatcher delivery rules', () => {
  let dispatcher: NotificationsDispatcher;
  let items: unknown[];
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    items = [];
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    rpc.mockImplementation(async (name: string) => ({ data: name.endsWith('_claim') ? { items } : {} }));
    send.mockResolvedValue('sent');
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', Buffer.from('{"project_id":"test"}').toString('base64'));
    vi.stubEnv('MARKETING_PUBLIC_URL', 'https://web.example/');
    const status = new QueueStatus();
    status.enabled = false;
    dispatcher = new NotificationsDispatcher(status);
  });
  afterEach(async () => {
    await dispatcher.onApplicationShutdown();
    warn.mockRestore();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('groups iPhone messages by conversation and keeps them visible', async () => {
    items = [row()];
    await dispatcher.tick();
    expect(send).toHaveBeenCalledWith({
      token,
      notification: { title: 'Trần Hoàng', body: 'Thứ Bảy 9:30 nhé.' },
      data: {
        screen: 'conversation',
        id: 'c1',
        kind: 'message',
        notificationId: '10000000-0000-4000-8000-000000000001',
        title: 'Trần Hoàng',
        body: 'Thứ Bảy 9:30 nhé.',
        sentAt: '2026-12-24T07:00:00.500Z',
      },
      apns: { payload: { aps: { sound: 'default', threadId: 'c1' } } },
    });
  });

  it('sends a plain notification for the claim shape of the previous migration', async () => {
    items = [{ id: 'n1', title: 'Lịch hẹn', body: 'Nội dung', data: { id: 'a1' }, devices: [{ token }] }];
    await dispatcher.tick();
    expect(send).toHaveBeenCalledWith({
      token,
      notification: { title: 'Lịch hẹn', body: 'Nội dung' },
      data: { id: 'a1' },
    });
  });

  it('adds a listing picture only from a secure public address', async () => {
    const listing = { kind: 'property', image_id: 'm1', devices: [{ token, platform: 'android' }] };
    items = [row(listing)];
    await dispatcher.tick();
    expect(send.mock.calls[0][0].notification.imageUrl).toBe('https://web.example/api/catalog/media/m1?public=true');
    vi.stubEnv('MARKETING_PUBLIC_URL', 'http://web.example');
    await dispatcher.tick();
    expect(send.mock.calls[1][0].notification).not.toHaveProperty('imageUrl');
  });

  it('keeps the device when Firebase rejects the message rather than the token', async () => {
    items = [row()];
    send.mockRejectedValue(
      Object.assign(new Error('Exactly one of topic, token or condition is required'), {
        errorInfo: { code: 'messaging/invalid-argument' },
      }),
    );
    await dispatcher.tick();
    expect(removeEq).not.toHaveBeenCalled();
  });

  it('sends chat messages about a second later, once for a burst', async () => {
    await dispatcher.onModuleInit();
    for (let i = 0; i < 3; i++) conversationEvents.emit('message:new', { conversationId: 'c1', message: {} });
    await vi.advanceTimersByTimeAsync(900);
    expect(claims()).toBe(0);
    await vi.advanceTimersByTimeAsync(200);
    expect(claims()).toBe(1);
    conversationEvents.emit('message:new', { conversationId: 'c1', message: {} });
    await dispatcher.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(claims()).toBe(1);
  });

  it('never runs two ticks in parallel and repeats once for work that arrived meanwhile', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    rpc.mockImplementation(async (name: string) => {
      if (name.endsWith('_claim')) await gate;
      return { data: { items: [] } };
    });
    const first = dispatcher.tick();
    const others = [dispatcher.tick(), dispatcher.tick()];
    await vi.advanceTimersByTimeAsync(10);
    expect(claims()).toBe(1);
    release();
    await Promise.all([first, ...others]);
    expect(claims()).toBe(2);
  });

  it.each([
    ['missing', '', 'chưa được cấu hình'],
    ['malformed', 'not-a-service-account', 'không hợp lệ'],
  ])('keeps the server and the in-app list working with a %s key', async (_, value, text) => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', value);
    items = [row(), row()];
    await dispatcher.onModuleInit();
    conversationEvents.emit('message:new', { conversationId: 'c1', message: {} });
    await vi.advanceTimersByTimeAsync(2000);
    expect(claims()).toBe(0);
    await dispatcher.tick();
    const finished = rpc.mock.calls.filter(([name]) => name === 'pose_system_notification_finish');
    expect(finished.map(([, args]) => [args.p_status, args.p_error])).toEqual([
      ['Skipped', 'FIREBASE_NOT_CONFIGURED'],
      ['Skipped', 'FIREBASE_NOT_CONFIGURED'],
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(text);
    if (value) expect(warn.mock.calls[0][0]).not.toContain(value);
    expect(send).not.toHaveBeenCalled();
  });
});
