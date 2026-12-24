import type { WebRequest } from '../../common/http.js';
import { uuidPattern } from '../../common/catalog.js';
import { catalogAdmin, catalogError, catalogInput, catalogJson } from '../catalog/catalog.service.js';
import { customerSession, discoveryError } from './customer.service.js';

type Context = { params: Promise<{ id: string }> };

const reasons = ['Sold', 'WrongPrice', 'WrongInfo', 'WrongPhotos', 'Duplicate', 'Other'];

function text(value: unknown, max: number) {
  return value === undefined || (typeof value === 'string' && value.trim().length <= max);
}

/** A customer says a listing is wrong or no longer available. */
export async function report(request: WebRequest, context: Context) {
  try {
    const access = await customerSession(request);
    if ('error' in access) return access.error;
    const { id } = await context.params;
    if (!uuidPattern.test(id)) return catalogError('NOT_FOUND', 'Không tìm thấy bất động sản.', 404);
    const parsed = await catalogInput(request);
    if ('error' in parsed) return parsed.error;
    const { reason, note } = parsed.input;
    if (
      Object.keys(parsed.input).some((key) => !['reason', 'note'].includes(key)) ||
      typeof reason !== 'string' ||
      !reasons.includes(reason) ||
      !text(note, 500)
    )
      return catalogError('INVALID_INPUT', 'Nội dung báo tin không hợp lệ.', 400);
    const words = typeof note === 'string' ? note.trim() : '';
    if (reason === 'Other' && words.length < 5)
      return catalogError('NOTE_REQUIRED', 'Hãy mô tả vấn đề (ít nhất 5 ký tự).', 400);
    const result = await access.client.rpc('pose_report_property', {
      p_property: id,
      p_reason: reason,
      p_note: words,
    });
    if (result.error?.message?.includes('REPORT_LIMIT'))
      return catalogError('RATE_LIMIT', 'Bạn đã báo nhiều tin hôm nay. Vui lòng thử lại vào ngày mai.', 429);
    return result.error ? discoveryError(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể gửi báo tin.', 503);
  }
}

/** A customer rates a finished viewing; sending again replaces the review. */
export async function review(request: WebRequest, context: Context) {
  try {
    const access = await customerSession(request);
    if ('error' in access) return access.error;
    const { id } = await context.params;
    if (!uuidPattern.test(id)) return catalogError('NOT_FOUND', 'Không tìm thấy lịch hẹn.', 404);
    const parsed = await catalogInput(request);
    if ('error' in parsed) return parsed.error;
    const { rating, comment } = parsed.input;
    if (
      Object.keys(parsed.input).some((key) => !['rating', 'comment'].includes(key)) ||
      !Number.isInteger(rating) ||
      (rating as number) < 1 ||
      (rating as number) > 5 ||
      !text(comment, 1000)
    )
      return catalogError('INVALID_INPUT', 'Đánh giá không hợp lệ.', 400);
    const result = await access.client.rpc('pose_review_appointment', {
      p_id: id,
      p_rating: rating,
      p_comment: typeof comment === 'string' ? comment.trim() : '',
    });
    if (result.error?.message?.includes('NOT_REVIEWABLE'))
      return catalogError('NOT_REVIEWABLE', 'Bạn có thể đánh giá sau khi buổi xem hoàn thành.', 409);
    if (result.error?.code === 'P0002') return catalogError('NOT_FOUND', 'Không tìm thấy lịch hẹn.', 404);
    return result.error ? discoveryError(result.error) : catalogJson({ item: result.data });
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể gửi đánh giá.', 503);
  }
}

export async function adminList(request: WebRequest) {
  try {
    const access = await catalogAdmin();
    if (access.error) return access.error;
    const query = request.nextUrl.searchParams,
      page = Number(query.get('page') || 1),
      kind = query.get('kind') || 'reports',
      filter = query.get('filter') || 'all';
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 10000 ||
      !['reports', 'reviews'].includes(kind) ||
      !['all', 'open'].includes(filter)
    )
      return catalogError('INVALID_PAGE', 'Bộ lọc không hợp lệ.', 400);
    const result = await access.client.rpc('pose_admin_feedback', {
      p_kind: kind,
      p_page: page,
      p_open: filter === 'open',
    });
    return result.error ? discoveryError(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể tải phản hồi khách hàng.', 503);
  }
}

export async function resolve(request: WebRequest, context: Context) {
  try {
    const access = await catalogAdmin(request);
    if (access.error) return access.error;
    const { id } = await context.params;
    if (!uuidPattern.test(id) || (await request.text()).trim())
      return catalogError('INVALID_INPUT', 'Yêu cầu không hợp lệ.', 400);
    const result = await access.client.rpc('pose_resolve_property_report', { p_id: id });
    return result.error ? discoveryError(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể cập nhật báo tin.', 503);
  }
}
