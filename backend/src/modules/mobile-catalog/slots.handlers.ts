import { uuidPattern } from '../../common/catalog.js';
import { type WebRequest } from '../../common/http.js';
import { authenticatedSession, authClient } from '../auth/session.js';
import { catalogError, catalogJson } from '../catalog/catalog.service.js';

function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/u.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}

function vietnamToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

function inNext30Days(value: string) {
  const today = Date.parse(`${vietnamToday()}T00:00:00Z`);
  const requested = Date.parse(`${value}T00:00:00Z`);
  return requested >= today && requested <= today + 30 * 24 * 60 * 60 * 1000;
}

function slotDate(date: string, hour: number) {
  return new Date(`${date}T${String(hour).padStart(2, '0')}:00:00+07:00`);
}

function validStart(value: string, date: string) {
  const parsed = new Date(value);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString() === value &&
    parsed.getUTCMinutes() === 0 &&
    parsed.getUTCSeconds() === 0 &&
    parsed.getUTCMilliseconds() === 0 &&
    date.length === 10
  );
}

export async function appointmentSlots(request: WebRequest) {
  try {
    const session = await authenticatedSession();
    if (!session) return catalogError('UNAUTHORIZED', 'Vui lòng đăng nhập.', 401);
    if (session.role !== 'User') return catalogError('FORBIDDEN', 'Chỉ khách hàng mới được đặt lịch xem.', 403);

    const params = request.nextUrl.searchParams;
    const propertyId = params.get('property_id');
    const date = params.get('date');
    const start = params.get('start');
    const keys = [...params.keys()];
    if (
      !propertyId ||
      !uuidPattern.test(propertyId) ||
      !date ||
      !validDate(date) ||
      !inNext30Days(date) ||
      keys.some((key) => !['property_id', 'date', 'start'].includes(key)) ||
      params.getAll('property_id').length !== 1 ||
      params.getAll('date').length !== 1 ||
      params.getAll('start').length > 1 ||
      (start !== null &&
        (!validStart(start, date) ||
          ![...Array(10)].some((_, index) => slotDate(date, index + 8).toISOString() === start)))
    )
      return catalogError('INVALID_INPUT', 'Bất động sản hoặc ngày không hợp lệ.', 400);

    const client = authClient(session.access);
    const now = Date.now();
    const hours = Array.from({ length: 10 }, (_, index) => index + 8);
    const slots: Array<{
      start: string;
      end: string;
      available: boolean;
      sales: Array<{ id: string; name: string; reason: string | null; recommended: boolean }>;
    }> = [];
    for (let offset = 0; offset < hours.length; offset += 4) {
      const batch = await Promise.all(
        hours.slice(offset, offset + 4).map(async (hour) => {
          const slotStart = slotDate(date, hour);
          const slotEnd = new Date(slotStart.getTime() + 60 * 60 * 1000);
          if (slotStart.getTime() < now + 60 * 60 * 1000)
            return { start: slotStart.toISOString(), end: slotEnd.toISOString(), available: false, sales: [] };
          const result = await client.rpc('pose_ai_appointment_options', {
            p_property: propertyId,
            p_start: slotStart.toISOString(),
          });
          if (result.error) throw result.error;
          const raw = (result.data || {}) as {
            sales?: Array<{ id: string; full_name?: string; name?: string; reason?: string; recommended?: boolean }>;
          };
          const sales = (raw.sales || []).map((value) => ({
            id: value.id,
            name: value.name || value.full_name || '',
            reason: value.reason || null,
            recommended: Boolean(value.recommended),
          }));
          return { start: slotStart.toISOString(), end: slotEnd.toISOString(), available: sales.length > 0, sales };
        }),
      );
      slots.push(...batch);
    }
    const selected = start ? slots.find((slot) => slot.start === start) : undefined;
    return catalogJson({
      date,
      slots: slots.map(({ start: slotStart, end, available }) => ({ start: slotStart, end, available })),
      sales: selected?.sales || [],
    });
  } catch (error) {
    if (error && typeof error === 'object' && (error as { code?: string }).code === 'P0002')
      return catalogError('NOT_FOUND', 'Không tìm thấy bất động sản.', 404);
    return catalogError('APPOINTMENTS_UNAVAILABLE', 'Chưa thể tải khung giờ đặt lịch.', 503);
  }
}
