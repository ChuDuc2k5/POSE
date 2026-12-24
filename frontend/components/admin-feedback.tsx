'use client';
import { useEffect, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { catalogRequest } from '@/lib/catalog-client';

type Report = {
  id: string;
  reason: string;
  note: string;
  created_at: string;
  resolved_at: string | null;
  property_code: string | null;
  property_name: string | null;
  customer_name: string | null;
};
type Review = {
  id: string;
  rating: number;
  comment: string;
  created_at: string;
  property_code: string | null;
  property_name: string | null;
  customer_name: string | null;
  sales_name: string | null;
};
type Feedback = { items: (Report | Review)[]; total: number; open: number; average: number | null };

const reasons: Record<string, string> = {
  Sold: 'Đã bán hoặc đã cho thuê',
  WrongPrice: 'Sai giá',
  WrongInfo: 'Sai thông tin mô tả',
  WrongPhotos: 'Ảnh không đúng thực tế',
  Duplicate: 'Tin bị trùng',
  Other: 'Lý do khác',
};
const views = {
  open: { label: 'Tin bị báo – chưa xử lý', query: 'kind=reports&filter=open' },
  reports: { label: 'Tin bị báo – tất cả', query: 'kind=reports&filter=all' },
  reviews: { label: 'Đánh giá buổi xem nhà', query: 'kind=reviews' },
} as const;
const time = (value: string) => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const home = (item: Report | Review) =>
  [item.property_code, item.property_name].filter(Boolean).join(' · ') || 'Bất động sản đã gỡ';

export function AdminFeedback() {
  const [data, setData] = useState<Feedback | null>(null),
    [view, setView] = useState<keyof typeof views>('open'),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(true),
    [saving, setSaving] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    catalogRequest<Feedback>(`/api/admin/feedback?${views[view].query}&page=${page}`, { signal: controller.signal })
      .then((result) => {
        setData(result);
        setError('');
        if (page > 1 && !result.items.length) setPage(Math.max(1, Math.ceil(result.total / 12)));
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message || 'Chưa thể tải phản hồi.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [view, page, revision]);
  function show(next: keyof typeof views) {
    setData(null);
    setView(next);
    setPage(1);
    setBusy(true);
  }
  function turn(step: number) {
    setPage((value) => value + step);
    setBusy(true);
  }
  async function resolve(id: string) {
    setSaving(id);
    try {
      await catalogRequest(`/api/admin/property-reports/${id}/resolve`, { method: 'POST' });
      setRevision((value) => value + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thể cập nhật báo tin.');
    } finally {
      setSaving(null);
    }
  }
  return (
    <div className="admin-inquiries">
      <div className="discovery-heading">
        <span className="eyebrow">Ý KIẾN TỪ ỨNG DỤNG</span>
        <h1>Phản hồi khách hàng</h1>
        <p>
          {data?.open ?? 0} tin bị báo chưa xử lý
          {data?.average != null && ` · Điểm buổi xem trung bình ${String(data.average).replace('.', ',')}/5`}
        </p>
      </div>
      <div className="inbox-toolbar">
        <label>
          Hiển thị{' '}
          <select value={view} onChange={(e) => show(e.target.value as keyof typeof views)}>
            {Object.entries(views).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          className="button secondary"
          onClick={() => {
            setBusy(true);
            setRevision((value) => value + 1);
          }}
        >
          <RefreshCw size={16} /> Tải lại
        </button>
      </div>
      {error && (
        <p role="alert" className="discovery-field-error">
          {error}
        </p>
      )}
      {busy ? (
        <p role="status">Đang tải phản hồi…</p>
      ) : data?.items.length ? (
        <div className="customer-inquiry-list">
          {data.items.map((item) =>
            'rating' in item ? (
              <article className="customer-inquiry-card" key={item.id}>
                <div className="customer-section-heading">
                  <h2>{home(item)}</h2>
                  <span className="inquiry-status Received">{item.rating}/5 sao</span>
                </div>
                <p>
                  {item.customer_name || 'Khách đã xoá tài khoản'} · Chuyên viên {item.sales_name || 'chưa rõ'} ·{' '}
                  {time(item.created_at)}
                </p>
                {item.comment && <p className="property-description">{item.comment}</p>}
              </article>
            ) : (
              <article className="customer-inquiry-card" key={item.id}>
                <div className="customer-section-heading">
                  <h2>{home(item)}</h2>
                  <span className="inquiry-status Received">{item.resolved_at ? 'Đã xử lý' : 'Mới'}</span>
                </div>
                <p>
                  <strong>{reasons[item.reason] || item.reason}</strong> · {item.customer_name || 'Khách hàng'} ·{' '}
                  {time(item.created_at)}
                </p>
                {item.note && <p className="property-description">{item.note}</p>}
                {!item.resolved_at && (
                  <button
                    className="button secondary"
                    disabled={saving === item.id}
                    onClick={() => void resolve(item.id)}
                  >
                    <Check size={16} /> Đánh dấu đã xử lý
                  </button>
                )}
              </article>
            ),
          )}
        </div>
      ) : (
        !error && <p className="customer-empty">Không có phản hồi trong danh sách này.</p>
      )}
      <div className="discovery-pagination">
        <button className="button secondary" disabled={page <= 1 || busy} onClick={() => turn(-1)}>
          Trang trước
        </button>
        <span>
          Trang {page} / {Math.max(1, Math.ceil((data?.total || 0) / 12))}
        </span>
        <button className="button secondary" disabled={busy || page * 12 >= (data?.total || 0)} onClick={() => turn(1)}>
          Trang sau
        </button>
      </div>
    </div>
  );
}
