import { validOrigin, type WebRequest } from '../../common/http.js';
import { authenticatedSession, authClient } from '../auth/session.js';
import { catalogError, catalogInput, catalogJson } from '../catalog/catalog.service.js';
import { uuidPattern } from '../../common/catalog.js';
async function access(request: WebRequest, write = false) {
  if (write && !validOrigin(request))
    return { error: catalogError('INVALID_ORIGIN', 'Yêu cầu không hợp lệ.', 403) } as const;
  const session = await authenticatedSession();
  if (!session) return { error: catalogError('UNAUTHORIZED', 'Vui lòng đăng nhập.', 401) } as const;
  if (session.role !== 'User')
    return { error: catalogError('FORBIDDEN', 'Chức năng này dành cho khách hàng.', 403) } as const;
  return { client: authClient(session.access) } as const;
}
function db(error: { code?: string; message?: string }) {
  if (error.code === 'P0002') return catalogError('NOT_FOUND', 'Không tìm thấy lịch hẹn.', 404);
  if (error.message?.includes('NOT_CANCELLABLE') || error.code === 'P0003')
    return catalogError('NOT_CANCELLABLE', 'Lịch hẹn không thể huỷ ở trạng thái hiện tại.', 409);
  if (error.code === '42501') return catalogError('FORBIDDEN', 'Bạn không có quyền với lịch hẹn này.', 403);
  return catalogError('UNAVAILABLE', 'Chưa thể xử lý lịch hẹn.', 503);
}
export async function list(request: WebRequest) {
  try {
    const a = await access(request);
    if ('error' in a) return a.error;
    const q = request.nextUrl.searchParams,
      scope = q.get('scope') || 'upcoming',
      page = Number(q.get('page') || 1);
    if (
      ![...q.keys()].every((key) => ['scope', 'page'].includes(key)) ||
      !['upcoming', 'past'].includes(scope) ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 10000
    )
      return catalogError('INVALID_INPUT', 'Bộ lọc lịch hẹn không hợp lệ.', 400);
    const result = await a.client.rpc('pose_customer_appointments', { p_scope: scope, p_page: page });
    return result.error ? db(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể tải lịch hẹn.', 503);
  }
}
export async function detail(request: WebRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const a = await access(request);
    if ('error' in a) return a.error;
    const id = (await context.params).id;
    if (!uuidPattern.test(id)) return catalogError('NOT_FOUND', 'Không tìm thấy lịch hẹn.', 404);
    const result = await a.client.rpc('pose_customer_appointment_detail', { p_id: id });
    return result.error ? db(result.error) : catalogJson({ item: result.data });
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể tải lịch hẹn.', 503);
  }
}
export async function cancel(request: WebRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const a = await access(request, true);
    if ('error' in a) return a.error;
    const id = (await context.params).id;
    if (!uuidPattern.test(id)) return catalogError('NOT_FOUND', 'Không tìm thấy lịch hẹn.', 404);
    const parsed = await catalogInput(request);
    if ('error' in parsed) return parsed.error;
    if (
      Object.keys(parsed.input).some((key) => key !== 'reason') ||
      (parsed.input.reason !== undefined &&
        (typeof parsed.input.reason !== 'string' || parsed.input.reason.length > 1000))
    )
      return catalogError('INVALID_INPUT', 'Lý do huỷ không hợp lệ.', 400);
    const result = await a.client.rpc('pose_customer_appointment_cancel', {
      p_id: id,
      p_reason: parsed.input.reason || '',
    });
    return result.error ? db(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể huỷ lịch hẹn.', 503);
  }
}
