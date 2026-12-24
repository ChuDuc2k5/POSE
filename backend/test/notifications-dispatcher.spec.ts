const rpc = vi.fn();
const removeEq = vi.fn();
const remove = vi.fn(() => ({ eq: removeEq }));
const send = vi.fn();
import { Logger } from '@nestjs/common';
const loggerWarn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

vi.mock('../src/modules/supabase/supabase.service.js', () => ({
  systemClient: () => ({ rpc, from: () => ({ delete: remove }) }),
}));
vi.mock('firebase-admin/app', () => ({
  getApps: vi.fn(() => []),
  initializeApp: vi.fn(),
  cert: vi.fn((value) => value),
}));
vi.mock('firebase-admin/messaging', () => ({ getMessaging: vi.fn(() => ({ send })) }));

import { NotificationsDispatcher } from '../src/modules/notifications/notifications.dispatcher.js';
import { QueueStatus } from '../src/modules/queue/queue.module.js';

function claimed() {
  return {
    items: [
      {
        id: '10000000-0000-4000-8000-000000000001',
        title: 'Lịch hẹn mới',
        body: 'Nội dung',
        data: { screen: 'appointment', id: 'x' },
        devices: [{ token: 'abcdefghijklmnopqrstuv', platform: 'android' }],
      },
    ],
  };
}

describe('notification dispatcher', () => {
  const status = new QueueStatus();
  let dispatcher: NotificationsDispatcher;
  beforeEach(() => {
    rpc.mockReset();
    send.mockReset();
    remove.mockClear();
    removeEq.mockReset();
    vi.unstubAllEnvs();
    dispatcher = new NotificationsDispatcher(status);
    rpc.mockImplementation(async (name: string) => (name.includes('claim') ? { data: claimed() } : { data: {} }));
  });
  afterAll(() => loggerWarn.mockRestore());

  it('sends FCM and marks the row Sent', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', Buffer.from(JSON.stringify({ project_id: 'test' })).toString('base64'));
    await dispatcher.tick();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: { title: 'Lịch hẹn mới', body: 'Nội dung' },
        data: { screen: 'appointment', id: 'x' },
      }),
    );
    expect(rpc).toHaveBeenCalledWith('pose_system_notification_finish', expect.objectContaining({ p_status: 'Sent' }));
  });
  it('removes an unregistered token and marks the row Failed', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', Buffer.from(JSON.stringify({ project_id: 'test' })).toString('base64'));
    send.mockRejectedValue(
      Object.assign(new Error('unregistered'), { errorInfo: { code: 'messaging/registration-token-not-registered' } }),
    );
    await dispatcher.tick();
    expect(remove).toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith(
      'pose_system_notification_finish',
      expect.objectContaining({ p_status: 'Failed' }),
    );
  });
  it('marks rows Skipped without Firebase and logs the missing configuration once', async () => {
    await dispatcher.tick();
    await dispatcher.tick();
    expect(rpc).toHaveBeenCalledWith(
      'pose_system_notification_finish',
      expect.objectContaining({ p_status: 'Skipped' }),
    );
    expect(loggerWarn).toHaveBeenCalledTimes(1);
  });
  it('marks provider errors Failed and never retries the claimed row', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', Buffer.from(JSON.stringify({ project_id: 'test' })).toString('base64'));
    send.mockRejectedValue(new Error('FCM unavailable'));
    await dispatcher.tick();
    expect(rpc).toHaveBeenCalledWith(
      'pose_system_notification_finish',
      expect.objectContaining({ p_status: 'Failed' }),
    );
  });
  it('serves the second device and marks the row Sent after one device fails', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', Buffer.from(JSON.stringify({ project_id: 'test' })).toString('base64'));
    rpc.mockImplementation(async (name: string) =>
      name.includes('claim')
        ? {
            data: {
              items: [
                {
                  ...claimed().items[0],
                  kind: 'system',
                  devices: [
                    { token: 'first-device-token-123456', platform: 'android' },
                    { token: 'second-device-token-123456', platform: 'android' },
                  ],
                },
              ],
            },
          }
        : { data: {} },
    );
    send.mockRejectedValueOnce(new Error('first device failed')).mockResolvedValueOnce('message-id');
    await dispatcher.tick();
    expect(send).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledWith('pose_system_notification_finish', expect.objectContaining({ p_status: 'Sent' }));
    expect(remove).not.toHaveBeenCalled();
  });
  it('builds the Android property and data-only message payloads', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', Buffer.from(JSON.stringify({ project_id: 'test' })).toString('base64'));
    vi.stubEnv('MARKETING_PUBLIC_URL', 'https://app.example');
    rpc.mockImplementation(async (name: string) =>
      name.includes('claim')
        ? {
            data: {
              items: [
                {
                  id: '10000000-0000-4000-8000-000000000002',
                  kind: 'property',
                  title: 'Căn phù hợp',
                  body: 'Quận 1',
                  data: { screen: 'property', id: '20000000-0000-4000-8000-000000000001', count: 2 },
                  image_id: '30000000-0000-4000-8000-000000000001',
                  devices: [{ token: 'property-device-token-123456', platform: 'android' }],
                },
                {
                  id: '10000000-0000-4000-8000-000000000003',
                  kind: 'message',
                  title: 'Nguyễn Văn A',
                  body: 'Xin chào',
                  created_at: '2026-12-24T07:00:00.000Z',
                  data: { screen: 'conversation', id: '40000000-0000-4000-8000-000000000001' },
                  devices: [{ token: 'message-device-token-123456', platform: 'android' }],
                },
              ],
            },
          }
        : { data: {} },
    );
    await dispatcher.tick();
    expect(send).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        notification: {
          title: 'Căn phù hợp',
          body: 'Quận 1',
          imageUrl: 'https://app.example/api/catalog/media/30000000-0000-4000-8000-000000000001?public=true',
        },
        data: {
          screen: 'property',
          id: '20000000-0000-4000-8000-000000000001',
          count: '2',
          kind: 'property',
          notificationId: '10000000-0000-4000-8000-000000000002',
        },
        android: {
          priority: 'high',
          notification: { channelId: 'terava_updates', tag: '10000000-0000-4000-8000-000000000002' },
        },
      }),
    );
    const message = send.mock.calls[1][0];
    expect(message.notification).toBeUndefined();
    expect(message.data).toEqual({
      screen: 'conversation',
      id: '40000000-0000-4000-8000-000000000001',
      kind: 'message',
      notificationId: '10000000-0000-4000-8000-000000000003',
      title: 'Nguyễn Văn A',
      body: 'Xin chào',
      sentAt: '2026-12-24T07:00:00.000Z',
    });
    expect(message.android).toEqual({ priority: 'high', ttl: 2419200000 });
  });
  it('removes only invalid tokens and skips rows without devices', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', Buffer.from(JSON.stringify({ project_id: 'test' })).toString('base64'));
    const token = 'invalid-token-device-123456';
    rpc.mockImplementation(async (name: string) =>
      name.includes('claim')
        ? {
            data: {
              items: [
                { ...claimed().items[0], kind: 'system', devices: [{ token, platform: 'android' }] },
                { ...claimed().items[0], id: '10000000-0000-4000-8000-000000000004', devices: [] },
              ],
            },
          }
        : { data: {} },
    );
    send.mockRejectedValue(
      Object.assign(new Error(`The registration token ${token} is not a valid FCM registration token`), {
        errorInfo: { code: 'messaging/invalid-argument' },
      }),
    );
    await dispatcher.tick();
    expect(removeEq).toHaveBeenCalledWith('token', token);
    const finishCalls = rpc.mock.calls.filter(([name]) => name === 'pose_system_notification_finish');
    expect(finishCalls).toEqual(
      expect.arrayContaining([
        [
          'pose_system_notification_finish',
          expect.objectContaining({ p_status: 'Failed', p_error: expect.not.stringContaining(token) }),
        ],
        ['pose_system_notification_finish', expect.objectContaining({ p_status: 'Skipped', p_error: 'NO_DEVICE' })],
      ]),
    );
  });
});
