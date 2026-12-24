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
  if (error.message?.includes('NOT_RESCHEDULABLE'))
    return catalogError('NOT_RESCHEDULABLE', 'Lịch hẹn không thể đổi ở trạng thái hiện tại.', 409);
  if (error.message?.includes('APPOINTMENT_CHANGED'))
    return catalogError('APPOINTMENT_CHANGED', 'Lịch hẹn vừa được thay đổi. Vui lòng xem lại giờ hẹn mới.', 409);
  if (error.message?.includes('APPOINTMENT_OVERLAP') || error.code === '23P01')
    return catalogError('APPOINTMENT_OVERLAP', 'Khung giờ này vừa có người đặt. Vui lòng chọn giờ khác.', 409);
  if (error.message?.includes('SALES_NOT_AVAILABLE'))
    return catalogError(
      'SALES_NOT_AVAILABLE',
      'Chuyên viên không còn phụ trách lịch này. Bạn hãy huỷ và đặt lịch mới.',
      409,
    );
  if (error.message?.includes('TIME_WINDOW_INVALID'))
    return catalogError('TIME_WINDOW_INVALID', 'Khung giờ này không còn đặt được. Vui lòng chọn giờ khác.', 400);
  if (error.message?.includes('NOT_CANCELLABLE') || error.code === 'P0003')
    return catalogError('NOT_CANCELLABLE', 'Lịch hẹn không thể huỷ ở trạng thái hiện tại.', 409);
  if (error.code === '42501') return catalogError('FORBIDDEN', 'Bạn không có quyền với lịch hẹn này.', 403);
  return catalogError('UNAVAILABLE', 'Chưa thể xử lý lịch hẹn.', 503);
}
function validDate(value: string) {
  const time = Date.parse(`${value}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
  );
}
function instant(value: unknown) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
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
export async function slots(request: WebRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const a = await access(request);
    if ('error' in a) return a.error;
    const id = (await context.params).id;
    if (!uuidPattern.test(id)) return catalogError('NOT_FOUND', 'Không tìm thấy lịch hẹn.', 404);
    const q = request.nextUrl.searchParams,
      date = q.get('date') || '';
    if ([...q.keys()].join() !== 'date' || !validDate(date))
      return catalogError('INVALID_INPUT', 'Ngày hẹn không hợp lệ.', 400);
    const result = await a.client.rpc('pose_customer_appointment_slots', { p_id: id, p_date: date });
    if (result.error?.message?.includes('INVALID_INPUT'))
      return catalogError('INVALID_INPUT', 'Ngày hẹn không hợp lệ.', 400);
    return result.error ? db(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể tải khung giờ.', 503);
  }
}
export async function reschedule(request: WebRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const a = await access(request, true);
    if ('error' in a) return a.error;
    const id = (await context.params).id;
    if (!uuidPattern.test(id)) return catalogError('NOT_FOUND', 'Không tìm thấy lịch hẹn.', 404);
    const parsed = await catalogInput(request);
    if ('error' in parsed) return parsed.error;
    const { start, from } = parsed.input;
    if (Object.keys(parsed.input).some((key) => !['start', 'from'].includes(key)) || !instant(start) || !instant(from))
      return catalogError('INVALID_INPUT', 'Giờ hẹn mới không hợp lệ.', 400);
    const result = await a.client.rpc('pose_customer_appointment_reschedule', {
      p_id: id,
      p_start: start,
      p_from: from,
    });
    return result.error ? db(result.error) : catalogJson({ item: result.data });
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể đổi lịch hẹn.', 503);
  }
}
