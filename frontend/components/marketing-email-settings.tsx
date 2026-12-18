'use client';
import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';

type Preference = { enabled: boolean; behavior_enabled: boolean; email: string | null };

export function MarketingEmailSettings() {
  const [state, setState] = useState<Preference | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const load = () =>
      fetch('/api/account/marketing-email', { cache: 'no-store', signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error();
          setState(await response.json());
        });
    load().catch(() => {
      if (!controller.signal.aborted) setError('Chưa thể tải cài đặt.');
    });
    // The behaviour switch above can change whether email is available.
    const refresh = () => void load().catch(() => undefined);
    window.addEventListener('lead-behavior-changed', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('lead-behavior-changed', refresh);
    };
  }, []);

  async function update(next: boolean) {
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/account/marketing-email', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Chưa thể lưu cài đặt. Vui lòng thử lại.');
      setState(data);
    } catch (e) {
      setError((e as Error).message || 'Chưa thể lưu cài đặt. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  }

  const enabled = state?.enabled === true;
  const blocked = state !== null && (!state.behavior_enabled || !state.email);
  const status = state === null ? 'Đang tải…' : enabled ? `Đã bật · gửi tới ${state.email}` : 'Đã tắt';

  return (
    <section className="profile-panel" aria-labelledby="marketing-email-settings">
      <div className="profile-panel-heading">
        <span className="profile-panel-icon">
          <Mail size={20} aria-hidden="true" />
        </span>
        <div>
          <h2 id="marketing-email-settings">Nhận email gợi ý bất động sản</h2>
          <p>
            Dựa trên nhu cầu TERAVA ghi nhận từ hành vi của bạn, chúng tôi gửi email khi có căn mới hoặc căn giảm giá phù
            hợp (tối đa 1 email mỗi 3 ngày), kèm bản tin gợi ý hằng tuần. Mỗi email đều có liên kết hủy nhận.
          </p>
        </div>
      </div>
      <div className="contact-setting">
        <div>
          <strong id="marketing-email-toggle-label">Gửi email gợi ý cho tôi</strong>
          {(state !== null || !error) && <small aria-live="polite">{saving ? 'Đang lưu…' : status}</small>}
        </div>
        <button
          type="button"
          role="switch"
          aria-labelledby="marketing-email-toggle-label"
          aria-checked={enabled}
          className={`contact-switch${enabled ? ' is-on' : ''}`}
          disabled={state === null || saving || (!enabled && blocked)}
          onClick={() => void update(!enabled)}
        >
          <span />
        </button>
      </div>
      {state && !enabled && !state.behavior_enabled && (
        <p>Bật “Cá nhân hóa tư vấn bất động sản” ở trên để dùng tính năng này.</p>
      )}
      {state && !enabled && state.behavior_enabled && !state.email && (
        <p>Tài khoản cần có email đã xác minh để nhận email gợi ý.</p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
