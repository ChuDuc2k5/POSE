import { randomUUID } from 'node:crypto';
import { validOrigin, WebRequest } from '../../common/http.js';
import { authenticatedSession, authClient, consumeAttempt } from '../auth/session.js';
import { storageClient } from '../supabase/supabase.service.js';
import { catalogError, catalogInput, catalogJson } from '../catalog/catalog.service.js';
import { uuidPattern } from '../../common/catalog.js';
import { conversationEvents } from '../../common/conversation-events.js';

// Only a path this backend created may reach the storage key.
const imagePathPattern = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpeg|png|webp)$/i;
const invalid = () => catalogError('INVALID_INPUT', 'Dữ liệu không hợp lệ.', 400);
const database = (error: { code?: string; message?: string }) => {
  const message = error.message || '';
  if (message.includes('FORBIDDEN') || error.code === '42501')
    return catalogError('FORBIDDEN', 'Bạn không có quyền truy cập cuộc trò chuyện này.', 403);
  if (message.includes('NOT_FOUND') || error.code === 'P0002')
    return catalogError('NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.', 404);
  if (message.includes('CUSTOMER_REQUIRED'))
    return catalogError(
      'CUSTOMER_REQUIRED',
      'Bạn hãy đặt lịch xem hoặc gửi yêu cầu tư vấn trước, sau đó có thể nhắn tin với chuyên viên phụ trách.',
      409,
    );
  if (message.includes('NO_SALES'))
    return catalogError('NO_SALES', 'Hiện chưa có chuyên viên phù hợp. Vui lòng thử lại sau.', 409);
  if (message.includes('RATE_LIMIT'))
    return catalogError('RATE_LIMIT', 'Bạn đã gửi quá nhiều tin nhắn. Vui lòng thử lại sau.', 429);
  if (message.includes('TOO_LARGE')) return catalogError('TOO_LARGE', 'Ảnh tối đa 5 MB.', 413);
  if (message.includes('INVALID_INPUT') || ['22023', '22P02'].includes(error.code || '')) return invalid();
  return catalogError('UNAVAILABLE', 'Chưa thể xử lý cuộc trò chuyện.', 503);
};

async function access(request: WebRequest, write = false) {
  if (write && !validOrigin(request))
    return { error: catalogError('INVALID_ORIGIN', 'Yêu cầu không hợp lệ.', 403) } as const;
  const session = await authenticatedSession({ writable: false });
  if (!session) return { error: catalogError('UNAUTHORIZED', 'Vui lòng đăng nhập.', 401) } as const;
  if (!['User', 'Sales'].includes(session.role))
    return { error: catalogError('FORBIDDEN', 'Chức năng này không dành cho tài khoản quản trị.', 403) } as const;
  return { session, client: authClient(session.access) } as const;
}

function id(value: string) {
  return uuidPattern.test(value) ? value : null;
}

function publicMessage(value: Record<string, unknown>) {
  const message = { ...value };
  delete message.customerAuthId;
  delete message.salesAuthId;
  delete message.senderAuthId;
  delete message.attachmentPath;
  return message;
}

async function publicMessagesResponse(response: Response | undefined) {
  if (!response) return catalogError('UNAVAILABLE', 'Chưa thể tải tin nhắn.', 503);
  if (response.status >= 300) return response;
  const body = (await response.clone().json()) as Record<string, unknown>;
  const items = Array.isArray(body.items) ? body.items : [];
  const storage = storageClient().storage.from('conversation-images');
  const publicItems = await Promise.all(
    items.map(async (item) => {
      if (!item || typeof item !== 'object') return item;
      const message = publicMessage(item as Record<string, unknown>);
      const path = (item as Record<string, unknown>).attachmentPath;
      if ((item as Record<string, unknown>).kind !== 'image' || typeof path !== 'string') return message;
      if (!imagePathPattern.test(path)) return message;
      const signed = await storage.createSignedUrl(path, 600);
      return signed.error ? message : { ...message, url: signed.data.signedUrl };
    }),
  );
  return catalogJson({ ...body, items: publicItems });
}

async function rpc(request: WebRequest, name: string, args: Record<string, unknown> = {}, write = false) {
  try {
    const a = await access(request, write);
    if ('error' in a) return a.error;
    const result = await a.client.rpc(name, args);
    return result.error ? database(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể xử lý cuộc trò chuyện.', 503);
  }
}

export const list = (request: WebRequest) => {
  const limit = Number(request.nextUrl.searchParams.get('limit') || 20);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) return Promise.resolve(invalid());
  return rpc(request, 'pose_mobile_conversations', {
    p_cursor: request.nextUrl.searchParams.get('cursor'),
    p_limit: limit,
  });
};

export const unread = (request: WebRequest) => rpc(request, 'pose_mobile_conversations_unread_count');

export async function create(request: WebRequest) {
  const a = await access(request, true);
  if ('error' in a) return a.error;
  const parsed = await catalogInput(request);
  if ('error' in parsed || Object.keys(parsed.input).some((key) => !['propertyId', 'leadId'].includes(key)))
    return invalid();
  const propertyId = parsed.input.propertyId;
  const leadId = parsed.input.leadId;
  if (
    a.session.role === 'User' &&
    (leadId !== undefined || (propertyId !== undefined && (typeof propertyId !== 'string' || !id(propertyId))))
  )
    return invalid();
  if (a.session.role === 'Sales' && (typeof leadId !== 'string' || !id(leadId) || propertyId !== undefined))
    return invalid();
  try {
    const result = await a.client.rpc('pose_mobile_conversation_create', {
      p_property_id: propertyId || null,
      p_lead_id: leadId || null,
    });
    return result.error ? database(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể mở cuộc trò chuyện.', 503);
  }
}

export async function messages(request: WebRequest, context: { params: Promise<{ id: string }> }) {
  const conversationId = id((await context.params).id);
  const q = request.nextUrl.searchParams;
  if (!conversationId || [...q.keys()].some((key) => !['before', 'limit'].includes(key))) return invalid();
  const limit = Number(q.get('limit') || 30);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) return invalid();
  const response = await rpc(request, 'pose_mobile_conversation_messages', {
    p_conversation: conversationId,
    p_before: q.get('before'),
    p_limit: limit,
  });
  return publicMessagesResponse(response);
}

export async function message(request: WebRequest, context: { params: Promise<{ id: string }> }) {
  const conversationId = id((await context.params).id);
  if (!conversationId) return invalid();
  const a = await access(request, true);
  if ('error' in a) return a.error;
  if (
    !consumeAttempt('conversation-message-burst', a.session.user.id, 20, 10_000) ||
    !consumeAttempt('conversation-message', a.session.user.id, 300)
  )
    return catalogError('RATE_LIMIT', 'Bạn đã gửi quá nhiều tin nhắn. Vui lòng thử lại sau.', 429);
  const parsed = await catalogInput(request);
  if (
    'error' in parsed ||
    Object.keys(parsed.input).some((key) => !['clientId', 'kind', 'body', 'propertyId', 'appointmentId'].includes(key))
  )
    return invalid();
  const input = parsed.input;
  if (
    typeof input.clientId !== 'string' ||
    !uuidPattern.test(input.clientId) ||
    !['text', 'property', 'appointment'].includes(String(input.kind))
  )
    return invalid();
  try {
    const result = await a.client.rpc('pose_mobile_conversation_message', {
      p_conversation: conversationId,
      p_client_id: input.clientId,
      p_kind: input.kind,
      p_body: typeof input.body === 'string' ? input.body : null,
      p_property_id: input.propertyId || null,
      p_appointment_id: input.appointmentId || null,
    });
    if (result.error) return database(result.error);
    const data = result.data as Record<string, unknown>;
    conversationEvents.emit('message:new', { conversationId, message: data });
    return catalogJson(publicMessage(data));
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể gửi tin nhắn.', 503);
  }
}

export async function image(request: WebRequest, context: { params: Promise<{ id: string }> }) {
  const conversationId = id((await context.params).id);
  if (!conversationId) return invalid();
  const a = await access(request, true);
  if ('error' in a) return a.error;
  if (!consumeAttempt('conversation-image', a.session.user.id, 10))
    return catalogError('RATE_LIMIT', 'Bạn đã gửi quá nhiều ảnh. Vui lòng thử lại sau.', 429);
  if (Number(request.headers.get('content-length')) > 5 * 1024 * 1024 + 10000)
    return catalogError('TOO_LARGE', 'Ảnh tối đa 5 MB.', 413);
  try {
    const form = await request.formData();
    if ([...form.keys()].some((key) => !['clientId', 'file'].includes(key))) return invalid();
    const clientId = form.get('clientId');
    const file = form.get('file');
    if (
      !(file instanceof File) ||
      typeof clientId !== 'string' ||
      !uuidPattern.test(clientId) ||
      !file.size ||
      file.size > 5 * 1024 * 1024
    )
      return invalid();
    const bytes = Buffer.from(await file.arrayBuffer());
    const signatures: [string, string, string][] = [
      ['jpeg', 'image/jpeg', 'ffd8ff'],
      ['png', 'image/png', '89504e470d0a1a0a'],
      ['webp', 'image/webp', '52494646'],
    ];
    const match = signatures.find(([, , magic]) => bytes.subarray(0, magic.length / 2).toString('hex') === magic);
    if (!match || (match[0] === 'webp' && bytes.subarray(8, 12).toString('ascii') !== 'WEBP')) return invalid();
    const messageId = randomUUID();
    const path = `${conversationId}/${messageId}.${match[0]}`;
    const storage = storageClient().storage.from('conversation-images');
    const upload = await storage.upload(path, bytes, { contentType: match[1], upsert: false });
    if (upload.error) return catalogError('UNAVAILABLE', 'Chưa thể tải ảnh lên.', 503);
    const result = await a.client.rpc('pose_mobile_conversation_image', {
      p_conversation: conversationId,
      p_message_id: messageId,
      p_client_id: clientId,
      p_path: path,
    });
    if (result.error) {
      await storage.remove([path]);
      return database(result.error);
    }
    const signed = await storage.createSignedUrl(path, 600);
    if (signed.error) return catalogError('UNAVAILABLE', 'Chưa thể tạo liên kết ảnh.', 503);
    const data = result.data as Record<string, unknown>;
    const eventData = { ...data, url: signed.data.signedUrl };
    conversationEvents.emit('message:new', { conversationId, message: eventData });
    return catalogJson(publicMessage(eventData));
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể tải ảnh lên.', 503);
  }
}

export async function read(request: WebRequest, context: { params: Promise<{ id: string }> }) {
  const conversationId = id((await context.params).id);
  if (!conversationId) return invalid();
  const result = await rpc(request, 'pose_mobile_conversation_read', { p_conversation: conversationId }, true);
  if (result && result.status < 300) {
    const data = (await result.clone().json()) as Record<string, unknown>;
    conversationEvents.emit('conversation:read', data);
    return catalogJson(publicMessage(data));
  }
  return result;
}
