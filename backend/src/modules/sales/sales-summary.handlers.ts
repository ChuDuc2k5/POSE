import { type WebRequest } from '../../common/http.js';
import { authenticatedSession, authClient } from '../auth/session.js';
import { catalogError, catalogJson } from '../catalog/catalog.service.js';
export async function summary(_request: WebRequest) {
  try {
    const session = await authenticatedSession();
    if (!session) return catalogError('UNAUTHORIZED', 'Vui lòng đăng nhập.', 401);
    if (session.role !== 'Sales') return catalogError('FORBIDDEN', 'Chức năng này dành cho Sales.', 403);
    const result = await authClient(session.access).rpc('pose_sales_summary');
    return result.error ? catalogError('UNAVAILABLE', 'Chưa thể tải tổng quan Sales.', 503) : catalogJson(result.data);
  } catch {
    return catalogError('UNAVAILABLE', 'Chưa thể tải tổng quan Sales.', 503);
  }
}
