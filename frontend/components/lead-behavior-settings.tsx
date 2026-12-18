'use client';
import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';

const settingLabel = 'Cá nhân hóa tư vấn bất động sản';

export function LeadBehaviorSettings() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/account/lead-behavior', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        setEnabled(data.enabled === true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Chưa thể tải cài đặt.');
      });
    return () => controller.abort();
  }, []);

  async function update(next: boolean) {
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/account/lead-behavior', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      setEnabled(data.enabled === true);
      window.dispatchEvent(new Event('lead-behavior-changed'));
    } catch {
      setError('Chưa thể lưu cài đặt. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  }

  const status = enabled === null ? 'Đang tải…' : enabled ? 'Đã bật' : 'Đã tắt';

  return (
    <section className="profile-panel" aria-labelledby="lead-behavior-settings">
      <div className="profile-panel-heading">
        <span className="profile-panel-icon">
          <ShieldCheck size={20} aria-hidden="true" />
        </span>
        <div>
          <h2 id="lead-behavior-settings">{settingLabel}</h2>
          <p>
            Cho phép TERAVA dùng lượt xem, mục yêu thích, câu hỏi về căn và lịch đặt trong 14 ngày để đánh giá mức quan
            tâm và chuyển nhu cầu cho chuyên viên phụ trách căn. Tắt mục này sẽ xóa dữ liệu đã ghi nhận và dừng email
            gợi ý.
          </p>
        </div>
      </div>
      <div className="contact-setting">
        <div>
          <strong id="lead-behavior-toggle-label">Cho phép dùng thông tin trên để tư vấn</strong>
          {(enabled !== null || !error) && <small aria-live="polite">{saving ? 'Đang lưu…' : status}</small>}
        </div>
        <button
          type="button"
          role="switch"
          aria-labelledby="lead-behavior-toggle-label"
          aria-checked={enabled === true}
          className={`contact-switch${enabled ? ' is-on' : ''}`}
          disabled={enabled === null || saving}
          onClick={() => void update(!enabled)}
        >
          <span />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
