import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { systemClient } from '../supabase/supabase.service.js';
import { Queue, Worker } from 'bullmq';
import { QueueStatus, queueConnection } from '../queue/queue.module.js';

type Claimed = { id: string; title: string; body: string; data: Record<string, unknown>; devices: { token: string }[] };
@Injectable()
export class NotificationsDispatcher implements OnModuleInit, OnApplicationShutdown {
  private queue?: Queue;
  private worker?: Worker;
  private timer?: ReturnType<typeof setInterval>;
  private warned = false;
  private firebaseWarned = false;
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
  }
  private firebase() {
    const encoded = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!encoded) return null;
    if (!getApps().length)
      initializeApp({ credential: cert(JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))) });
    return getMessaging();
  }
  async tick() {
    try {
      await systemClient().rpc('pose_system_notification_tick', { p_now: new Date().toISOString() });
      const claimed = await systemClient().rpc('pose_system_notification_claim', { p_limit: 50 });
      if (claimed.error) throw new Error(claimed.error.message);
      const messaging = this.firebase();
      for (const item of (claimed.data?.items || []) as Claimed[]) {
        if (!messaging) {
          if (!this.firebaseWarned) {
            this.firebaseWarned = true;
            this.logger.warn('FIREBASE_SERVICE_ACCOUNT chưa được cấu hình; thông báo vẫn lưu trong ứng dụng.');
          }
          await systemClient().rpc('pose_system_notification_finish', {
            p_id: item.id,
            p_status: 'Skipped',
            p_error: 'FIREBASE_NOT_CONFIGURED',
          });
          continue;
        }
        try {
          const devices = item.devices || [];
          for (const device of devices) {
            try {
              await messaging.send({
                token: device.token,
                notification: { title: item.title, body: item.body },
                data: Object.fromEntries(Object.entries(item.data || {}).map(([k, v]) => [k, String(v)])),
              });
            } catch (error) {
              const code = String((error as { errorInfo?: { code?: string } }).errorInfo?.code || '');
              if (code.includes('registration-token-not-registered') || code.includes('invalid-registration-token'))
                await systemClient().from('notification_devices').delete().eq('token', device.token);
              throw error;
            }
          }
          await systemClient().rpc('pose_system_notification_finish', {
            p_id: item.id,
            p_status: 'Sent',
            p_error: null,
          });
        } catch (error) {
          await systemClient().rpc('pose_system_notification_finish', {
            p_id: item.id,
            p_status: 'Failed',
            p_error: error instanceof Error ? error.message : 'FCM_FAILED',
          });
        }
      }
    } catch (error) {
      if (!this.warned) {
        this.warned = true;
        this.logger.warn(error instanceof Error ? error.message : 'Thông báo chưa sẵn sàng.');
      }
    }
  }
  async onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
    await this.worker?.close();
    await this.queue?.close();
  }
}
