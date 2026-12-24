import { SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import type { Request } from 'express';
import { authenticatedSession, authClient, sessionIdOf } from '../modules/auth/session.js';
import { systemClient } from '../modules/supabase/supabase.service.js';
import { frontendOrigins, withCookieContext } from '../common/http.js';
import { inquiryEvents } from '../common/inquiry-events.js';
import { accountEvents } from '../common/account-events.js';
import { conversationEvents } from '../common/conversation-events.js';
@WebSocketGateway({
  path: '/socket.io',
  addTrailingSlash: false,
  cors: { origin: frontendOrigins(), credentials: true },
})
export class GatewayGateway {
  @WebSocketServer()
  server: Server;
  private readonly notify = () => {
    void this.notifyAdmins().catch(() => {});
  };
  private readonly revokeAccount = (id: string) => {
    this.server.in(`user:${id}`).disconnectSockets(true);
  };
  private readonly endSession = (sessionId?: string) => {
    if (sessionId) this.server.in(`session:${sessionId}`).disconnectSockets(true);
  };
  private readonly publicConversationMessage = (
    message: Record<string, unknown>,
    userId: string,
  ): Record<string, unknown> => {
    const publicMessage: Record<string, unknown> = { ...message, mine: userId === message.senderAuthId };
    delete publicMessage.customerAuthId;
    delete publicMessage.salesAuthId;
    delete publicMessage.senderAuthId;
    delete publicMessage.attachmentPath;
    return publicMessage;
  };
  private readonly conversationMessage = async (payload: {
    conversationId?: string;
    id?: string;
    message?: Record<string, unknown> & {
      customerAuthId?: string;
      salesAuthId?: string;
      senderAuthId?: string;
      id?: string;
    };
  }) => {
    if (!this.server || !payload?.conversationId) return;
    const message = payload.message || {};
    const rooms = [message.customerAuthId, message.salesAuthId].filter(
      (value): value is string => typeof value === 'string',
    );
    for (const userId of rooms) {
      this.server.to(`user:${userId}`).emit('message:new', {
        conversationId: payload.conversationId,
        message: this.publicConversationMessage(message, userId),
      });
    }
    const recipient = rooms.find((userId) => userId !== message.senderAuthId);
    try {
      if (recipient && (message.id || payload.id) && (await this.server.in(`user:${recipient}`).fetchSockets()).length)
        await systemClient()
          .from('notifications')
          .update({ push_status: 'Skipped', push_error: 'RECIPIENT_ONLINE' })
          .eq('push_status', 'Pending')
          .eq('dedupe_key', `message:${message.id || payload.id}`);
    } catch {
      // Push state is best effort and must never make a message fail.
    }
  };
  private readonly conversationRead = (payload: {
    conversationId?: string;
    customerAuthId?: string;
    salesAuthId?: string;
    readerRole?: string;
    readAt?: string;
  }) => {
    if (!this.server || !payload?.conversationId) return;
    const publicPayload = {
      conversationId: payload.conversationId,
      readerRole: payload.readerRole,
      readAt: payload.readAt,
    };
    for (const userId of [payload.customerAuthId, payload.salesAuthId])
      if (typeof userId === 'string') this.server.to(`user:${userId}`).emit('conversation:read', publicPayload);
  };
  private async notifyAdmins() {
    for (const client of await this.server.in('role:Admin').fetchSockets()) {
      try {
        const session = await withCookieContext({ headers: client.data.sessionHeaders } as Request, undefined, () =>
          authenticatedSession({ writable: false }),
        );
        if (session?.role === 'Admin') client.emit('inquiry:received', { refresh: true });
        else client.disconnect(true);
      } catch {
        client.disconnect(true);
      }
    }
  }
  onModuleDestroy() {
    inquiryEvents.off('received', this.notify);
    accountEvents.off('revoked', this.revokeAccount);
    accountEvents.off('signed-out', this.endSession);
    conversationEvents.off('message:new', this.conversationMessage);
    conversationEvents.off('conversation:read', this.conversationRead);
  }
  afterInit(server: Server) {
    inquiryEvents.on('received', this.notify);
    accountEvents.on('revoked', this.revokeAccount);
    accountEvents.on('signed-out', this.endSession);
    conversationEvents.on('message:new', this.conversationMessage);
    conversationEvents.on('conversation:read', this.conversationRead);
    server.use(async (client, next) => {
      try {
        const token: unknown = client.handshake.auth.token;
        const headers = {
          ...client.handshake.headers,
          ...(typeof token === 'string' ? { authorization: `Bearer ${token}` } : {}),
        };
        if (headers.origin && !frontendOrigins().includes(headers.origin)) throw new Error('INVALID_ORIGIN');
        const session = await withCookieContext({ headers } as Request, undefined, () =>
          authenticatedSession({ writable: false }),
        );
        if (!session) throw new Error('UNAUTHORIZED');
        client.data.sessionHeaders = headers;
        client.data.principal = {
          id: session.user.id,
          role: session.role,
          sessionId: sessionIdOf(session.access),
        };
        next();
      } catch {
        next(new Error('UNAUTHORIZED'));
      }
    });
  }
  async handleConnection(client: Socket) {
    await client.join(`user:${client.data.principal.id}`);
    await client.join(`role:${client.data.principal.role}`);
    if (client.data.principal.sessionId) await client.join(`session:${client.data.principal.sessionId}`);
  }
  async campaignProgress(campaignIds: string[]) {
    if (!this.server || !campaignIds.length) return;
    const clients = await this.server.in('role:Admin').fetchSockets();
    await Promise.all(
      clients.map(async (client) => {
        try {
          const session = await withCookieContext({ headers: client.data.sessionHeaders } as Request, undefined, () =>
            authenticatedSession({ writable: false }),
          );
          if (session?.role !== 'Admin') {
            client.disconnect(true);
            return;
          }
          client.emit('campaign.progress', { campaignIds });
        } catch {
          client.disconnect(true);
        }
      }),
    );
  }
  async callStatus(call: Record<string, unknown>) {
    if (!this.server || typeof call.id !== 'string') return;
    const payload = Object.fromEntries(
      [
        'id',
        'status',
        'end_reason',
        'started_at',
        'answered_at',
        'ended_at',
        'updated_at',
        'recording_status',
        'transcript_status',
      ].map((key) => [key, call[key]]),
    );
    const clients = [
      ...(await this.server.fetchSockets()),
      ...(await this.server.of('/voice').in(`voice:${call.id}`).fetchSockets()),
    ];
    await Promise.all(
      clients.map(async (client) => {
        try {
          const session = await withCookieContext({ headers: client.data.sessionHeaders } as Request, undefined, () =>
            authenticatedSession({ writable: false }),
          );
          if (!session) {
            client.disconnect(true);
            return;
          }
          if (!['Admin', 'Sales'].includes(session.role)) return;
          // RLS rechecks the current assignment before each emission.
          const visible = await authClient(session.access).from('calls').select('id').eq('id', call.id).maybeSingle();
          if (!visible.error && visible.data?.id === call.id) client.emit('call.status', payload);
        } catch {
          client.disconnect(true);
        }
      }),
    );
    if (typeof call.campaign_id === 'string') await this.campaignProgress([call.campaign_id]);
  }
  @SubscribeMessage('message')
  async handleMessage(client: Socket, _payload: unknown) {
    const session = await withCookieContext({ headers: client.data.sessionHeaders } as Request, undefined, () =>
      authenticatedSession({ writable: false }),
    );
    if (!session || session.role !== client.data.principal.role) {
      client.disconnect(true);
      return;
    }
    client.emit('message', { message: 'Hello from NestJS Backend!' });
  }
  private readonly typingAt = new WeakMap<Socket, number>();
  @SubscribeMessage('typing')
  async handleTyping(client: Socket, payload: unknown) {
    const now = Date.now();
    const previous = this.typingAt.get(client) || 0;
    if (
      now - previous < 2000 ||
      !payload ||
      typeof payload !== 'object' ||
      typeof (payload as { conversationId?: unknown }).conversationId !== 'string'
    )
      return;
    const conversationId = (payload as { conversationId: string }).conversationId;
    if (!/^[0-9a-f-]{36}$/i.test(conversationId)) return;
    this.typingAt.set(client, now);
    const session = await withCookieContext({ headers: client.data.sessionHeaders } as Request, undefined, () =>
      authenticatedSession({ writable: false }),
    );
    if (!session) return;
    const result = await authClient(session.access).rpc('pose_mobile_conversation_member', {
      p_conversation: conversationId,
    });
    if (result.error || !result.data) return;
    const participants = await authClient(session.access).rpc('pose_mobile_conversation_other', {
      p_conversation: conversationId,
    });
    if (!participants.error && typeof participants.data === 'string')
      this.server.to(`user:${participants.data}`).emit('typing', { conversationId });
  }
}
