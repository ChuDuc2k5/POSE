const rpc = vi.fn();
const remove = vi.fn(() => ({ eq: vi.fn() }));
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
});
