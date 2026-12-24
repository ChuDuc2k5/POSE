'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, X } from 'lucide-react';

export type BookingProperty = { id: string; code: string; name: string; location?: string };
type Sales = { id: string; full_name: string; reason: string; recommended: boolean };
const hour = 3_600_000;
// Viewing times are Vietnam time wherever the visitor's device is.
const vietnamIso = (time: number) => new Date(time + 7 * hour).toISOString();
function firstSlot() {
  const iso = vietnamIso(Math.ceil((Date.now() + hour) / (hour / 2)) * (hour / 2));
  const time = iso.slice(11, 16);
  if (time < '08:00') return { date: iso.slice(0, 10), time: '08:00' };
  if (time > '19:30') return { date: vietnamIso(Date.now() + 24 * hour).slice(0, 10), time: '08:00' };
  return { date: iso.slice(0, 10), time };
}

export function BookingForm({
  property,
  signedIn,
  sessionId,
  onClose,
  onSuccess,
}: {
  property: BookingProperty;
  signedIn: boolean;
  sessionId?: string;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [initial] = useState(firstSlot);
  const [date, setDate] = useState(initial.date),
    [time, setTime] = useState(initial.time);
  // Sending the same booking again after a lost connection must not create a second one.
  const lastRequest = useRef({ payload: '', key: '' });
  const [sales, setSales] = useState<Sales[]>([]),
    [selected, setSelected] = useState(''),
    [note, setNote] = useState(''),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false),
    [loadingSales, setLoadingSales] = useState(true);
  // Without a verified profile phone the form asks for a contact number the consultant can call.
  const [needPhone, setNeedPhone] = useState(false),
    [phone, setPhone] = useState('');
  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    fetch('/api/account/profile', { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const p = data?.profile;
        if (p && !p.phoneVerified) {
          setNeedPhone(true);
          setPhone(p.phone || '');
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [signedIn]);
  const clearError = () => setError('');
  const minDate = vietnamIso(Date.now()).slice(0, 10),
    maxDate = vietnamIso(Date.now() + 60 * 24 * hour).slice(0, 10);
  const slots = useMemo(
    () =>
      Array.from({ length: 24 }, (_, i) => {
        const h = 8 + Math.floor(i / 2),
          m = i % 2 ? '30' : '00';
        return `${String(h).padStart(2, '0')}:${m}`;
      }),
    [],
  );
  // Empty while the date is cleared or half typed.
  const start = useMemo(() => {
    const value = new Date(`${date}T${time}:00+07:00`);
    return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  }, [date, time]);
  const unavailable = (slot: string) => {
    const value = new Date(`${date}T${slot}:00+07:00`);
    return value.getTime() < Date.now() + 3600000;
  };
  useEffect(() => {
    if (!start) return;
    let cancelled = false;
    const load = async () => {
      setError('');
      setLoadingSales(true);
      try {
        const response = await fetch(
          `/api/ai/appointments/options?property_id=${encodeURIComponent(property.id)}&start=${encodeURIComponent(start)}`,
        );
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Không thể tải danh sách chuyên viên.');
        if (!cancelled) {
          const list = (result.sales || []) as Sales[];
          setSales(list);
          setSelected((current) =>
            list.some((item) => item.id === current) ? current : list.find((item) => item.recommended)?.id || '',
          );
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Không thể tải danh sách chuyên viên.');
      } finally {
        if (!cancelled) setLoadingSales(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [property.id, start]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!signedIn) {
      setError('Vui lòng đăng nhập để đặt lịch.');
      return;
    }
    if (!start) {
      setError('Vui lòng chọn ngày xem.');
      return;
    }
    if (unavailable(time)) {
      setError('Khung giờ này đã qua hoặc chưa đủ trước 1 giờ.');
      return;
    }
    if (needPhone && !phone.trim()) {
      setError('Vui lòng nhập số điện thoại để chuyên viên liên hệ xác nhận lịch.');
      return;
    }
    setLoading(true);
    clearError();
    const booking = {
      property_id: property.id,
      start,
      sales_id: selected || null,
      note: note || null,
      session_id: sessionId || null,
      ...(needPhone ? { phone: phone.trim() } : {}),
    };
    const payload = JSON.stringify(booking);
    if (lastRequest.current.payload !== payload) lastRequest.current = { payload, key: crypto.randomUUID() };
    try {
      const response = await fetch('/api/ai/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...booking, request_key: lastRequest.current.key }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.code === 'PHONE_VERIFICATION_REQUIRED' || result.code === 'INVALID_PHONE') setNeedPhone(true);
        throw new Error(result.message || 'Không thể đặt lịch.');
      }
      const when = new Intl.DateTimeFormat('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
      }).format(new Date(result.start || start));
      onSuccess(
        `Đã gửi yêu cầu xem ${property.name} lúc ${when} với chuyên viên ${result.sales_name || 'TERAVA'}. Chuyên viên sẽ liên hệ xác nhận.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể đặt lịch.');
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className="ai-booking-form" aria-label="Đặt lịch xem">
      <div className="ai-booking-head">
        <div>
          <strong>
            <CalendarClock size={16} /> Đặt lịch xem
          </strong>
          <small>{property.name}</small>
        </div>
        <button type="button" className="ai-icon" onClick={onClose} aria-label="Đóng">
          <X size={16} />
        </button>
      </div>
      {!signedIn ? (
        <p>
          Vui lòng{' '}
          <a href={`/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`}>
            đăng nhập để đặt lịch
          </a>
          .
        </p>
      ) : (
        <form onSubmit={submit}>
          <div className="ai-booking-datetime">
            <label>
              Ngày
              <input
                type="date"
                value={date}
                min={minDate}
                max={maxDate}
                onChange={(e) => {
                  setDate(e.target.value);
                  clearError();
                }}
              />
            </label>
            <label>
              Giờ
              <select
                value={time}
                onChange={(e) => {
                  setTime(e.target.value);
                  clearError();
                }}
              >
                {slots.map((slot) => (
                  <option key={slot} value={slot} disabled={unavailable(slot)}>
                    {slot}
                    {unavailable(slot) ? ' · Đã qua' : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset>
            <legend>Chuyên viên tư vấn</legend>
            {loadingSales ? (
              <p className="ai-booking-loading" role="status">
                Đang tìm chuyên viên phù hợp…
              </p>
            ) : (
              <>
                <label className={!selected ? 'is-selected' : ''}>
                  <input
                    type="radio"
                    name="booking-sales"
                    checked={!selected}
                    onChange={() => {
                      setSelected('');
                      clearError();
                    }}
                  />
                  <span>
                    <strong>Để TERAVA chọn giúp</strong>
                    <small>Chọn chuyên viên phù hợp nhất</small>
                  </span>
                </label>
                {sales.map((item) => (
                  <label key={item.id} className={selected === item.id ? 'is-selected' : ''}>
                    <input
                      type="radio"
                      name="booking-sales"
                      checked={selected === item.id}
                      onChange={() => {
                        setSelected(item.id);
                        clearError();
                      }}
                    />
                    <span>
                      <strong>
                        {item.full_name}
                        {item.recommended && <em>Gợi ý</em>}
                      </strong>
                      <small>{item.reason}</small>
                    </span>
                  </label>
                ))}
              </>
            )}
          </fieldset>
          {needPhone && (
            <label>
              Số điện thoại liên hệ
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                maxLength={20}
                placeholder="Ví dụ: 0912345678"
                onChange={(e) => {
                  setPhone(e.target.value);
                  clearError();
                }}
                required
              />
              <small className="ai-booking-hint">Số chưa xác minh; chuyên viên sẽ gọi số này để xác nhận lịch.</small>
            </label>
          )}
          <label>
            Ghi chú (không bắt buộc)
            <textarea
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ví dụ: Tôi muốn xem nội thất…"
            />
          </label>
          {error && (
            <p className="ai-booking-error" role="alert">
              {error}
            </p>
          )}
          <div className="ai-booking-actions">
            <button type="submit" disabled={loading || loadingSales || !sales.length}>
              {loading ? 'Đang gửi…' : 'Xác nhận đặt lịch'}
            </button>
            <button type="button" className="ai-booking-cancel" onClick={onClose} disabled={loading}>
              Huỷ
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
