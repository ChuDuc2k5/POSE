import { createHash } from 'node:crypto';
import { cookies, type WebRequest } from '../../common/http.js';
import { systemClient } from '../supabase/supabase.service.js';
import { catalogError, catalogJson } from '../catalog/catalog.service.js';
import { discoveryError } from './customer.service.js';

const cookie = 'pose-guest-inquiries';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
async function guestToken() {
  const value = (await cookies()).get(cookie)?.value;
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
export async function GET(request: WebRequest) {
  try {
    const token = await guestToken();
    if (!token) return catalogJson({ items: [], total: 0, page: 1, pageSize: 12 });
    const page = Number(request.nextUrl.searchParams.get('page') || 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
      return catalogError('INVALID_PAGE', 'Trang không hợp lệ.', 400);
    const result = await systemClient().rpc('pose_read_browser_inquiries', {
      p_session_hash: hash(token),
      p_page: page,
      p_size: 12,
    });
    if (result.error) return discoveryError(result.error);
    return catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể tải yêu cầu trên trình duyệt này.', 503);
  }
}
