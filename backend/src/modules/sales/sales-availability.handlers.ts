import { validOrigin, type WebRequest } from '../../common/http.js';
import { authenticatedSession, authClient } from '../auth/session.js';
import { catalogError, catalogInput, catalogJson } from '../catalog/catalog.service.js';

const invalid = () => catalogError('INVALID_INPUT', 'Dữ liệu không hợp lệ.', 400);
async function access(request: WebRequest, write = false) {
  if (write && !validOrigin(request))
    return { error: catalogError('INVALID_ORIGIN', 'Yêu cầu không hợp lệ.', 403) } as const;
  const session = await authenticatedSession({ writable: false });
  if (!session) return { error: catalogError('UNAUTHORIZED', 'Vui lòng đăng nhập.', 401) } as const;
  if (session.role !== 'Sales')
    return { error: catalogError('FORBIDDEN', 'Chức năng này dành cho Sales.', 403) } as const;
  return { session, client: authClient(session.access) } as const;
}
export async function get(request: WebRequest) {
  try {
    const a = await access(request);
    if ('error' in a) return a.error;
    const result = await a.client.rpc('pose_sales_availability');
    return result.error
      ? catalogError('UNAVAILABLE', 'Chưa thể tải trạng thái nhận Lead.', 503)
      : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể tải trạng thái nhận Lead.', 503);
  }
}
export async function put(request: WebRequest) {
  try {
    const a = await access(request, true);
    if ('error' in a) return a.error;
    const parsed = await catalogInput(request);
    if (
      'error' in parsed ||
      Object.keys(parsed.input).some((key) => !['accepting', 'pausedUntil', 'reason'].includes(key))
    )
      return invalid();
    const input = parsed.input;
    if (
      typeof input.accepting !== 'boolean' ||
      (input.pausedUntil !== undefined &&
        (typeof input.pausedUntil !== 'string' || !Number.isFinite(Date.parse(input.pausedUntil)))) ||
      (input.reason !== undefined && (typeof input.reason !== 'string' || input.reason.length > 200))
    )
      return invalid();
    if (input.accepting === false && input.pausedUntil === undefined) return invalid();
    const result = await a.client.rpc('pose_sales_availability_update', {
      p_accepting: input.accepting,
      p_paused_until: input.pausedUntil || null,
      p_reason: input.reason || null,
    });
    if (result.error)
      return result.error.message.includes('FUTURE') ||
        result.error.message.includes('INVALID_INPUT') ||
        result.error.code === '22023'
        ? invalid()
        : catalogError('UNAVAILABLE', 'Chưa thể cập nhật trạng thái nhận Lead.', 503);
    return catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể cập nhật trạng thái nhận Lead.', 503);
  }
}
