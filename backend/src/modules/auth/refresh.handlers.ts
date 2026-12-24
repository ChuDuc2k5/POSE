import { WebRequest, WebResponse } from '../../common/http.js';
import { authenticatedSession } from './session.js';
import { signedInHome } from '../../common/roles.js';

const guestEntries = new Set(['/', '/sign-in', '/sign-up']);
const publicDestinations = new Set(['/consultation', '/guest/inquiries', '/tro-ly-ai']);
const staticDestinations = new Set([...guestEntries, ...publicDestinations]);
// Pages of this site that need an account. Each page still checks the role itself.
const accountDestination =
  /^\/(?:account|customer|sales|reports|appointments|leads|admin)(?:\/[a-z0-9-]+)*(?:\?[^#\\]*)?$/i;
export async function GET(request: WebRequest) {
  const requested = request.nextUrl.searchParams.get('next') || '';
  const catalogDestination =
    /^\/properties(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?(?:\?[^#]*)?$/i.test(requested);
  const next =
    staticDestinations.has(requested) || catalogDestination || accountDestination.test(requested) ? requested : null;
  try {
    const session = await authenticatedSession();
    const destination = session
      ? next && !guestEntries.has(next)
        ? next
        : signedInHome
      : next && (guestEntries.has(next) || publicDestinations.has(next) || catalogDestination)
        ? next
        : '/sign-in';
    const response = WebResponse.redirect(new URL(destination, request.url));
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch {
    return new WebResponse('Dịch vụ tài khoản tạm thời chưa khả dụng. Vui lòng tải lại trang.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}
