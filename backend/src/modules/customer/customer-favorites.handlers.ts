import { WebRequest } from '../../common/http.js';
import { customerSession, discoveryError } from './customer.service.js';
import { catalogError, catalogJson, publicListing } from '../catalog/catalog.service.js';

export async function GET(request: WebRequest) {
  try {
    const access = await customerSession();
    if ('error' in access) return access.error;
    const page = Number(request.nextUrl.searchParams.get('page') || 1),
      size = Number(request.nextUrl.searchParams.get('pageSize') || 12);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000 || !Number.isSafeInteger(size) || size < 1 || size > 50)
      return catalogError('INVALID_PAGE', 'Trang không hợp lệ.', 400);
    const result = await access.client.rpc('pose_read_favorites', { p_page: page, p_size: size });
    if (result.error) return discoveryError(result.error);
    const saved = result.data as { items?: { property?: unknown }[] } | null;
    return catalogJson({
      ...saved,
      items: (saved?.items || []).map((item) => ({ ...item, property: publicListing(item.property) })),
    });
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể tải danh sách yêu thích.', 503);
  }
}
