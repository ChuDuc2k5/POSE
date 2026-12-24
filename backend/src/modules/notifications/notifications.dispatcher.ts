import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getMessaging, type Message } from 'firebase-admin/messaging';
import { systemClient } from '../supabase/supabase.service.js';
import { Queue, Worker } from 'bullmq';
import { QueueStatus, queueConnection } from '../queue/queue.module.js';
import { conversationEvents } from '../../common/conversation-events.js';
import { marketingConfig } from '../marketing/marketing.worker.js';

type Device = { token: string; platform?: 'android' | 'ios' };
type Claimed = {
  id: string;
  kind?: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  created_at?: string;
  image_id?: string | null;
  devices?: Device[];
};

const messageTtl = 4 * 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class NotificationsDispatcher implements OnModuleInit, OnApplicationShutdown {
  private queue?: Queue;
  private worker?: Worker;
  private timer?: ReturnType<typeof setInterval>;
  private messageTimer?: ReturnType<typeof setTimeout>;
  private drainPromise?: Promise<void>;
  private rerun = false;
  private warned = false;
  private firebaseWarned = false;
  private firebaseInvalid = false;
  private eventsListening = false;
  private readonly logger = new Logger('NotificationsDispatcher');

  constructor(private readonly queues: QueueStatus) {}

  async onModuleInit() {
    if (this.queues.enabled) {
      try {
        this.queue = new Queue(process.env.NOTIFICATIONS_QUEUE_NAME || 'notifications', {
          connection: { ...queueConnection, maxRetriesPerRequest: 0 },
        });
        await this.queue.upsertJobScheduler(
          'notification-tick',
          { every: 30000 },
          { name: 'tick', data: {}, opts: { removeOnComplete: 20, removeOnFail: 20 } },
        );
        this.worker = new Worker(process.env.NOTIFICATIONS_QUEUE_NAME || 'notifications', () => this.tick(), {
          connection: { ...queueConnection, maxRetriesPerRequest: null },
          concurrency: 1,
        });
      } catch {
        this.queues.enabled = false;
      }
    }
    if (!this.queues.enabled) this.timer = setInterval(() => void this.tick(), 30000);
    if (this.firebase()) {
      conversationEvents.on('message:new', this.onMessage);
      this.eventsListening = true;
    }
  }

  private readonly onMessage = () => {
    if (this.messageTimer) return;
    this.messageTimer = setTimeout(() => {
      this.messageTimer = undefined;
      void this.tick().catch(() => {});
    }, 1000);
    this.messageTimer.unref?.();
  };

  private firebase() {
    const encoded = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
    if (!encoded || this.firebaseInvalid) return null;
    try {
      if (!getApps().length)
        initializeApp({ credential: cert(JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))) });
      return getMessaging();
    } catch {
      this.firebaseInvalid = true;
      return null;
    }
  }

  private stringData(data: Record<string, unknown>) {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value)]));
  }

  private imageUrl(item: Claimed) {
    if (item.kind !== 'property' || !item.image_id) return undefined;
    try {
      const base = new URL(marketingConfig().baseUrl);
      if (base.protocol !== 'https:') return undefined;
      return `${base.toString().replace(/\/$/, '')}/api/catalog/media/${encodeURIComponent(item.image_id)}?public=true`;
    } catch {
      return undefined;
    }
  }

  private message(item: Claimed, device: Device): Message {
    const baseData = this.stringData(item.data || {});
    const kind = item.kind;
    if (!kind) return { token: device.token, notification: { title: item.title, body: item.body }, data: baseData };

    const data = { ...baseData, kind, notificationId: item.id };
    if (kind === 'message') {
      const sentAt = item.created_at ? new Date(item.created_at).toISOString() : new Date().toISOString();
      const messageData = {
        ...data,
        screen: 'conversation',
        id: baseData.id || '',
        title: item.title,
        body: item.body,
        sentAt,
      };
      if (device.platform === 'android')
        return { token: device.token, data: messageData, android: { priority: 'high', ttl: messageTtl } };
      return {
        token: device.token,
        notification: { title: item.title, body: item.body },
        data: messageData,
        ...(device.platform === 'ios'
          ? { apns: { payload: { aps: { sound: 'default', threadId: messageData.id } } } }
          : {}),
      };
    }

    const imageUrl = this.imageUrl(item);
    if (device.platform === 'android')
      return {
        token: device.token,
        notification: { title: item.title, body: item.body, ...(imageUrl ? { imageUrl } : {}) },
        data,
        android: { priority: 'high', notification: { channelId: 'terava_updates', tag: item.id } },
      };
    return {
      token: device.token,
      notification: { title: item.title, body: item.body, ...(imageUrl ? { imageUrl } : {}) },
      data,
      ...(device.platform === 'ios' ? { apns: { payload: { aps: { sound: 'default' } } } } : {}),
    };
  }

  private errorText(error: unknown, token: string) {
    const info = error as { errorInfo?: { message?: string }; message?: string };
    const message = error instanceof Error ? error.message : info.errorInfo?.message || info.message || 'FCM_FAILED';
    return message.replaceAll(token, '[redacted]').slice(0, 1000);
  }

  // An invalid-argument answer can also be about our payload, so only FCM's own wording removes a device.
  private isInvalidToken(error: unknown) {
    const info = error as { errorInfo?: { code?: string; message?: string }; code?: string; message?: string };
    const code = String(info.errorInfo?.code || info.code || '');
    if (code.includes('registration-token-not-registered') || code.includes('invalid-registration-token')) return true;
    return (
      code.includes('invalid-argument') &&
      /not a valid FCM registration token/i.test(info.errorInfo?.message || info.message || '')
    );
  }

  private async runTick() {
    try {
      await systemClient().rpc('pose_system_notification_tick', { p_now: new Date().toISOString() });
      const claimed = await systemClient().rpc('pose_system_notification_claim', { p_limit: 50 });
      if (claimed.error) throw new Error(claimed.error.message);
      const messaging = this.firebase();
      for (const item of (claimed.data?.items || []) as Claimed[]) {
        if (!messaging) {
          if (!this.firebaseWarned) {
            this.firebaseWarned = true;
            this.logger.warn(
              this.firebaseInvalid
                ? 'FIREBASE_SERVICE_ACCOUNT không hợp lệ; thông báo vẫn lưu trong ứng dụng.'
                : 'FIREBASE_SERVICE_ACCOUNT chưa được cấu hình; thông báo vẫn lưu trong ứng dụng.',
            );
          }
          await systemClient().rpc('pose_system_notification_finish', {
            p_id: item.id,
            p_status: 'Skipped',
            p_error: 'FIREBASE_NOT_CONFIGURED',
          });
          continue;
        }
        const devices = item.devices || [];
        if (!devices.length) {
          await systemClient().rpc('pose_system_notification_finish', {
            p_id: item.id,
            p_status: 'Skipped',
            p_error: 'NO_DEVICE',
          });
          continue;
        }
        let delivered = false;
        let firstError: string | null = null;
        for (const device of devices) {
          try {
            await messaging.send(this.message(item, device));
            delivered = true;
          } catch (error) {
            if (!firstError) firstError = this.errorText(error, device.token);
            if (this.isInvalidToken(error)) {
              try {
                await systemClient().from('notification_devices').delete().eq('token', device.token);
              } catch {
                // A cleanup failure must not prevent delivery to another device.
              }
            }
          }
        }
        await systemClient().rpc('pose_system_notification_finish', {
          p_id: item.id,
          p_status: delivered ? 'Sent' : 'Failed',
          p_error: delivered ? null : firstError || 'FCM_FAILED',
        });
      }
    } catch (error) {
      if (!this.warned) {
        this.warned = true;
        this.logger.warn(error instanceof Error ? error.message : 'Thông báo chưa sẵn sàng.');
      }
    }
  }

  async tick() {
    if (this.drainPromise) {
      this.rerun = true;
      return this.drainPromise;
    }
    this.drainPromise = (async () => {
      do {
        this.rerun = false;
        await this.runTick();
      } while (this.rerun);
    })();
    try {
      await this.drainPromise;
    } finally {
      this.drainPromise = undefined;
    }
  }

  async onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
    if (this.messageTimer) clearTimeout(this.messageTimer);
    if (this.eventsListening) conversationEvents.off('message:new', this.onMessage);
    await this.worker?.close();
    await this.queue?.close();
  }
}
