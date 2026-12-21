import { validOrigin, type WebRequest } from '../../common/http.js';
import { authenticatedSession, authClient } from '../auth/session.js';
import { catalogError, catalogJson } from '../catalog/catalog.service.js';
import { uuidPattern } from '../../common/catalog.js';

const invalid = () => catalogError('INVALID_INPUT', 'Dữ liệu không hợp lệ.', 400);
const database = (error: { code?: string; message?: string }) => {
  if (error.message?.includes('FORBIDDEN') || error.code === '42501')
    return catalogError('FORBIDDEN', 'Bạn không có quyền sử dụng thông báo.', 403);
  if (error.message?.includes('INVALID_INPUT') || ['22023', '22P02'].includes(error.code || '')) return invalid();
  return catalogError('UNAVAILABLE', 'Chưa thể xử lý thông báo.', 503);
};
async function access(request: WebRequest, write = false) {
  if (write && !validOrigin(request))
    return { error: catalogError('INVALID_ORIGIN', 'Yêu cầu không hợp lệ.', 403) } as const;
  const session = await authenticatedSession();
  if (!session) return { error: catalogError('UNAUTHORIZED', 'Vui lòng đăng nhập.', 401) } as const;
  if (!['User', 'Sales'].includes(session.role))
    return { error: catalogError('FORBIDDEN', 'Chức năng này không dành cho quản trị viên.', 403) } as const;
  return { client: authClient(session.access) } as const;
}
async function body(request: WebRequest, keys: readonly string[], max = 8192) {
  const raw = await request.text();
  if (raw.length > max) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    return value && !Array.isArray(value) && Object.keys(value).every((key) => keys.includes(key)) ? value : null;
  } catch {
    return null;
  }
}
export async function list(request: WebRequest) {
  try {
    const a = await access(request);
    if ('error' in a) return a.error;
    const q = request.nextUrl.searchParams;
    if ([...q.keys()].some((key) => !['kind', 'cursor', 'limit'].includes(key))) return invalid();
    const kind = q.get('kind'),
      cursor = q.get('cursor'),
      limit = Number(q.get('limit') || 20);
    if (kind && !['appointment', 'lead', 'inquiry', 'property', 'system', 'message'].includes(kind)) return invalid();
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 50 ||
      (cursor &&
        (cursor.length > 300 ||
          !/^[^|]+\|[0-9a-fA-F-]{36}$/.test(cursor) ||
          !Number.isFinite(Date.parse(cursor.split('|', 1)[0]))))
    )
      return invalid();
    const result = await a.client.rpc('pose_mobile_notifications', { p_kind: kind, p_cursor: cursor, p_limit: limit });
    return result.error ? database(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể tải thông báo.', 503);
  }
}
export async function read(request: WebRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const a = await access(request, true);
    if ('error' in a) return a.error;
    const id = (await context.params).id;
    if (!uuidPattern.test(id)) return invalid();
    const result = await a.client.rpc('pose_mobile_notification_read', { p_id: id });
    return result.error ? database(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể cập nhật thông báo.', 503);
  }
}
export async function readAll(request: WebRequest) {
  try {
    const a = await access(request, true);
    if ('error' in a) return a.error;
    const result = await a.client.rpc('pose_mobile_notification_read_all');
    return result.error ? database(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể cập nhật thông báo.', 503);
  }
}
export async function remove(request: WebRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const a = await access(request, true);
    if ('error' in a) return a.error;
    const id = (await context.params).id;
    if (!uuidPattern.test(id)) return invalid();
    const result = await a.client.rpc('pose_mobile_notification_delete', { p_id: id });
    return result.error ? database(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể xoá thông báo.', 503);
  }
}
export async function device(request: WebRequest) {
  try {
    const a = await access(request, true);
    if ('error' in a) return a.error;
    const input = await body(request, ['token', 'platform']);
    if (
      !input ||
      typeof input.token !== 'string' ||
      input.token.length < 20 ||
      input.token.length > 4096 ||
      !['android', 'ios'].includes(String(input.platform))
    )
      return invalid();
    const result = await a.client.rpc('pose_mobile_notification_device', {
      p_token: input.token,
      p_platform: input.platform,
    });
    return result.error ? database(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể đăng ký thiết bị.', 503);
  }
}
export async function removeDevice(request: WebRequest) {
  try {
    const a = await access(request, true);
    if ('error' in a) return a.error;
    const input = await body(request, ['token']);
    if (!input || typeof input.token !== 'string' || input.token.length < 20 || input.token.length > 4096)
      return invalid();
    const result = await a.client.rpc('pose_mobile_notification_device_delete', { p_token: input.token });
    return result.error ? database(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể xoá thiết bị.', 503);
  }
}
export async function removeDevicePath(request: WebRequest, context: { params: Promise<{ token: string }> }) {
  const token = decodeURIComponent((await context.params).token);
  if (token.length < 20 || token.length > 4096) return invalid();
  try {
    const a = await access(request, true);
    if ('error' in a) return a.error;
    const result = await a.client.rpc('pose_mobile_notification_device_delete', { p_token: token });
    return result.error ? database(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể xoá thiết bị.', 503);
  }
}
