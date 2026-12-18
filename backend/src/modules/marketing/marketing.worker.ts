import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { frontendOrigins } from '../../common/http.js';
import { systemClient } from '../supabase/supabase.service.js';
import { selectListings, type SelectionItem } from './marketing.selector.js';
import { buildMarketingEmail, type MarketingItem } from './marketing.template.js';

const hours = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export function marketingConfig() {
  const user = process.env.GMAIL_SMTP_USER?.trim();
  const pass = process.env.GMAIL_SMTP_APP_PASSWORD?.replace(/\s+/g, '');
  const enabled =
    process.env.MARKETING_EMAIL_ENABLED === 'true' &&
    !!user &&
    !!pass &&
    !!process.env.SUPABASE_URL &&
    !!process.env.SUPABASE_SECRET_KEY;
  return {
    enabled,
    user,
    pass,
    fromName: process.env.MARKETING_EMAIL_FROM_NAME?.trim() || 'TERAVA',
    baseUrl: process.env.MARKETING_PUBLIC_URL?.trim() || process.env.APP_PUBLIC_URL?.trim() || frontendOrigins()[0],
    instantCooldown: `${hours('MARKETING_INSTANT_COOLDOWN_HOURS', 72)} hours`,
    digestInterval: `${hours('MARKETING_DIGEST_INTERVAL_HOURS', 168)} hours`,
  };
}

@Injectable()
export class MarketingEmailWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('MarketingEmail');
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  private transport?: Transporter;

  onApplicationBootstrap() {
    const config = marketingConfig();
    if (process.env.NODE_ENV === 'test' || !config.enabled) return;
    this.transport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: config.user, pass: config.pass },
    });
    const interval = Math.max(15000, Number(process.env.MARKETING_EMAIL_INTERVAL_MS) || 60000);
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref();
    void this.tick();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
    this.transport?.close();
  }

  async tick() {
    if (this.busy || !this.transport) return;
    this.busy = true;
    const config = marketingConfig();
    try {
      const planned = await systemClient()
        .rpc('pose_system_marketing_plan', {
          p_instant_cooldown: config.instantCooldown,
          p_digest_interval: config.digestInterval,
          p_limit: 20,
        })
        .abortSignal(AbortSignal.timeout(15000));
      if (planned.error) throw new Error(planned.error.code || 'PLAN_FAILED');
      await this.select();
      const claimed = await systemClient()
        .rpc('pose_system_marketing_claim', { p_limit: 10 })
        .abortSignal(AbortSignal.timeout(10000));
      if (claimed.error) throw new Error(claimed.error.code || 'CLAIM_FAILED');
      for (const item of (claimed.data?.items || []) as MarketingItem[]) await this.send(item, config);
    } catch (error) {
      this.logger.warn(`Chưa xử lý được hàng đợi email gợi ý (${(error as Error).message}).`);
    } finally {
      this.busy = false;
    }
  }

  // The agent chooses listings; a selection it cannot answer is decided by rule after ten minutes.
  private async select() {
    if (!process.env.AI_API_URL || process.env.MARKETING_AI_SELECTION_ENABLED === 'false') return;
    const claimed = await systemClient()
      .rpc('pose_system_marketing_selections_claim', { p_limit: 5 })
      .abortSignal(AbortSignal.timeout(10000));
    if (claimed.error) throw new Error(claimed.error.code || 'SELECTION_CLAIM_FAILED');
    for (const item of (claimed.data?.items || []) as SelectionItem[]) {
      let chosen: Awaited<ReturnType<typeof selectListings>>;
      try {
        chosen = await selectListings(item);
      } catch {
        this.logger.warn('Agent chưa chọn được căn gợi ý; sẽ thử lại hoặc dùng quy tắc sau 10 phút.');
        break;
      }
      const saved = await systemClient()
        .rpc('pose_system_marketing_select', { p_id: item.id, p_picks: chosen.picks, p_profile: chosen.profile })
        .abortSignal(AbortSignal.timeout(10000));
      if (saved.error) this.logger.warn(`Không lưu được lựa chọn của agent (${saved.error.code}).`);
    }
  }

  private async send(item: MarketingItem, config: ReturnType<typeof marketingConfig>) {
    let sent = false,
      failure: string | null = null;
    try {
      const mail = buildMarketingEmail(item, config.baseUrl);
      await this.transport!.sendMail({
        from: { name: config.fromName, address: config.user! },
        to: item.email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        headers: {
          'List-Unsubscribe': `<${mail.oneClickUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      });
      sent = true;
    } catch (error) {
      // Only the SMTP response code is kept: no address or message content.
      failure = String(
        (error as { responseCode?: number; code?: string }).responseCode ||
          (error as { code?: string }).code ||
          'SEND_FAILED',
      );
    }
    const attempts = sent ? 3 : 1;
    let lastError: string | undefined;
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const done = await systemClient()
          .rpc('pose_system_marketing_complete', { p_id: item.id, p_sent: sent, p_error: failure })
          .abortSignal(AbortSignal.timeout(10000));
        if (!done.error) return;
        lastError = done.error.code || 'COMPLETE_FAILED';
      } catch (error) {
        lastError = (error as Error).message || 'COMPLETE_FAILED';
      }
      if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
    }
    this.logger.warn(`Không cập nhật được trạng thái email (${lastError || 'COMPLETE_FAILED'}).`);
  }
}
