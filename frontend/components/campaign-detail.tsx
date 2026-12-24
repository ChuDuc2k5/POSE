'use client';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { catalogRequest } from '@/lib/catalog-client';
import { campaignFields, campaignErrors, labels } from '@/lib/campaign-validation';
import {
  audienceLabels,
  preflightHelp,
  reasonLabels,
  statusLabels,
  type Campaign,
  type Progress,
  type Preview,
} from '@/lib/campaign-types';
import { CampaignCallCosts } from './campaign-call-costs';
import { CampaignScripts } from './campaign-scripts';
import { CampaignConfirm } from './campaign-confirm';
import { CampaignAudienceMatch } from './campaign-audience-match';
import { CampaignMembers, CampaignHistory } from './campaign-members';
import { useSearchParams } from 'next/navigation';
const tabs = ['Cấu hình', 'Đối tượng', 'Kịch bản', 'Vận hành', 'Theo dõi', 'Lịch sử'];
const actions: Record<string, string> = {
  schedule: 'Lên lịch',
  start: 'Bắt đầu',
  pause: 'Tạm dừng',
  resume: 'Tiếp tục',
  cancel: 'Hủy chiến dịch',
};
const allowed: Record<string, string[]> = {
  DRAFT: ['schedule', 'start', 'cancel'],
  SCHEDULED: ['start', 'cancel'],
  RUNNING: ['pause', 'cancel'],
  PAUSED: ['resume', 'cancel'],
};
type Scheduler = {
  redis: boolean;
  repeatEvery: number;
  lastRunAt: string | null;
  lastResult: Record<string, unknown> | null;
  lastError: string | null;
};
type Option = { id: string; name: string };
function inputDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 16);
}
function CampaignDetailBase({ id }: { id: string }) {
  const searchParams = useSearchParams();
  const [c, setC] = useState<Campaign | null>(null),
    [form, setForm] = useState<Record<string, unknown>>({}),
    [tab, setTab] = useState(Math.min(5, Math.max(0, Number(searchParams.get('tab')) || 0))),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [fields, setFields] = useState<Record<string, string>>({}),
    [reason, setReason] = useState(''),
    [busy, setBusy] = useState(false),
    [rev, setRev] = useState(0),
    [products, setProducts] = useState<Option[]>([]),
    [action, setAction] = useState(''),
    [missing, setMissing] = useState<string[]>([]),
    [progress, setProgress] = useState<Progress | null>(null),
    [owners, setOwners] = useState<{ id: string; name: string; role: string }[]>([]);
  const [filters, setFilters] = useState<Record<string, unknown>>({}),
    [preview, setPreview] = useState<Preview | null>(null),
    [preflight, setPreflight] = useState<{ missing: string[]; revision: number; checkedAt: number } | null>(null);
  const [leadText, setLeadText] = useState('');
  const [scheduler, setScheduler] = useState<Scheduler | null>(null);
  useEffect(() => {
    if (tab !== 0) return;
    const controller = new AbortController();
    catalogRequest<{ items: { id: string; name: string; role: string }[] }>('/api/admin/campaigns/owners', {
      signal: controller.signal,
    })
      .then((r) => setOwners(r.items))
      .catch((e) => {
        if (e.name !== 'AbortError') setOwners([]);
      });
    return () => controller.abort();
  }, [tab]);
  useEffect(() => {
    if (tab !== 3) return;
    const controller = new AbortController();
    catalogRequest<Scheduler>('/api/admin/campaigns/scheduler', { signal: controller.signal })
      .then(setScheduler)
      .catch((e) => {
        if (e.name !== 'AbortError') setScheduler(null);
      });
    return () => controller.abort();
  }, [tab, rev]);
  useEffect(() => {
    if (tab !== 4) return;
    const socket = io({
      path: '/socket.io',
      addTrailingSlash: false,
      withCredentials: true,
      transports: ['websocket'],
    });
    socket.on('campaign.progress', (event: { campaignIds: string[] }) => {
      if (event.campaignIds.includes(id)) setRev((r) => r + 1);
    });
    const timer = setInterval(() => setRev((r) => r + 1), 60000);
    return () => {
      clearInterval(timer);
      socket.disconnect();
    };
  }, [id, tab]);
  useEffect(() => {
    if (tab !== 3) return;
    const controller = new AbortController();
    catalogRequest<{ item: string[] }>(`/api/admin/campaigns/${id}/preflight`, { signal: controller.signal })
      .then((r) => setPreflight({ missing: r.item, revision: rev, checkedAt: Date.now() }))
      .catch((e) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    return () => controller.abort();
  }, [id, tab, rev]);
  useEffect(() => {
    const controller = new AbortController();
    catalogRequest<{ item: Campaign; provider_ready: boolean }>(`/api/admin/campaigns/${id}`, {
      signal: controller.signal,
    })
      .then((r) => {
        setC(r.item);
        setForm(Object.fromEntries(campaignFields.map((k) => [k, r.item[k as keyof Campaign]])));
      })
      .catch((e) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    return () => controller.abort();
  }, [id, rev]);
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const all: Option[] = [];
      let page = 1;
      while (page <= 200) {
        const r = await catalogRequest<{ items: Option[]; total: number }>(
          `/api/admin/catalog/properties?status=Published&pageSize=50&page=${page}`,
          { signal: controller.signal },
        );
        all.push(...r.items);
        if (all.length >= r.total || !r.items.length) break;
        page++;
      }
      setProducts(all);
    })().catch((e) => {
      if (e.name !== 'AbortError') setError(e.message);
    });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (tab !== 4) return;
    const controller = new AbortController();
    catalogRequest<{ item: Progress }>(`/api/admin/campaigns/${id}/progress`, { signal: controller.signal })
      .then((r) => {
        setProgress(r.item);
        setC(r.item.campaign);
      })
      .catch((e) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    return () => controller.abort();
  }, [id, tab, rev]);
  async function run(path: string, body: unknown, method = 'POST') {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/admin/campaigns/${id}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) {
        setFields(data.field_errors || {});
        setMissing(data.missing || []);
        throw Error(data.message);
      }
      setMissing([]);
      setMessage('Đã cập nhật.');
      return data;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể cập nhật.');
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!c) return;
    const body = { ...form, version: c.version, reason };
    const errors = campaignErrors(body);
    setFields(errors);
    if (Object.keys(errors).length) {
      setError('Kiểm tra các trường được đánh dấu.');
      return;
    }
    if (await run('', body, 'PATCH')) setRev((r) => r + 1);
  }
  async function audience(save = false) {
    if (!c) return;
    const r = await run(save ? '/audience' : '/audience-preview', {
      filter: filters,
      ...(save ? { version: c.version, reason } : {}),
    });
    if (r) {
      setPreview(save ? r.item.preview : r.item);
      if (save) setRev((r) => r + 1);
    }
  }
  const change = (key: string, value: unknown) => setForm((f) => ({ ...f, [key]: value }));
  const preflightReady = preflight?.revision === rev;
  const checklist = Object.fromEntries(
    [
      'NAME',
      'PUBLISHED_SCRIPT',
      'ELIGIBLE_AUDIENCE',
      'BUDGET',
      'DAILY_LIMIT',
      'END_TIME',
      'TELEPHONY_NOT_CONFIGURED',
    ].map((k) => [k, preflightReady && !preflight!.missing.includes(k)]),
  );
  const runnable = preflightReady && preflight!.missing.length === 0;
  const futureStart = !!c?.start_time && !!preflight && Date.parse(c.start_time) > preflight.checkedAt;
  if (!c) return <p role="status">{error || 'Đang tải chiến dịch…'}</p>;
  return (
    <>
      <div className="catalog-title">
        <div>
          <span className="eyebrow">CHIẾN DỊCH GỌI</span>
          <h1>{c.name}</h1>
          <p>
            Phiên bản {c.version} · Cấu hình {c.config_version}
          </p>
        </div>
        <span className={`campaigns-status status-${c.status}`}>{statusLabels[c.status]}</span>
      </div>
      <section className="catalog-list-panel">
        <div className="catalog-section-tabs campaigns-tabs" role="tablist">
          {tabs.map((t, i) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === i}
              onClick={() => {
                setTab(i);
                setError('');
                setMessage('');
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="campaigns-panel" role="tabpanel">
          {error && (
            <p className="form-alert error" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="form-alert" role="status">
              {message}
            </p>
          )}
          {tab === 0 && (
            <form onSubmit={save}>
              <fieldset disabled={busy || !['DRAFT', 'PAUSED', 'RUNNING', 'SCHEDULED'].includes(c.status)}>
                <div className="catalog-form-grid">
                  <label className="catalog-field">
                    Người phụ trách
                    <select
                      value={String(form.owner_id ?? c.owner_id ?? '')}
                      onChange={(e) => change('owner_id', e.target.value || null)}
                    >
                      <option value="">Người tạo chiến dịch</option>
                      {owners.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} · {o.role}
                        </option>
                      ))}
                    </select>
                    {fields.owner_id && <small className="field-error">{fields.owner_id}</small>}
                  </label>
                  {Object.entries(labels).map(([k, label]) => (
                    <label
                      className={`catalog-field ${['description', 'objective'].includes(k) ? 'catalog-field-wide' : ''}`}
                      key={k}
                    >
                      {label}
                      {['description', 'objective'].includes(k) ? (
                        <textarea
                          value={String(form[k] ?? '')}
                          onChange={(e) => change(k, e.target.value)}
                          maxLength={2000}
                        />
                      ) : (
                        <input
                          aria-invalid={!!fields[k]}
                          type={
                            k.endsWith('_time')
                              ? 'datetime-local'
                              : k.startsWith('window_')
                                ? 'time'
                                : ['name', 'timezone'].includes(k)
                                  ? 'text'
                                  : 'number'
                          }
                          step={k.endsWith('_vnd') ? '0.01' : undefined}
                          value={
                            k.endsWith('_time') && form[k] ? inputDateTime(String(form[k])) : String(form[k] ?? '')
                          }
                          onChange={(e) =>
                            change(
                              k,
                              k.endsWith('_time')
                                ? e.target.value
                                  ? `${e.target.value}:00Z`
                                  : null
                                : ['name', 'timezone', 'window_start', 'window_end'].includes(k)
                                  ? e.target.value
                                  : e.target.value
                                    ? Number(e.target.value)
                                    : null,
                            )
                          }
                        />
                      )}
                      <small className={fields[k] ? 'catalog-field-error' : ''}>
                        {fields[k] ||
                          (k.endsWith('_time') ? 'Thời gian UTC; khung giờ gọi sử dụng múi giờ chiến dịch.' : '')}
                      </small>
                    </label>
                  ))}
                  <label className="catalog-field">
                    Sản phẩm đã công bố
                    <select
                      multiple
                      size={Math.min(5, Math.max(2, products.length))}
                      value={(form.property_ids as string[]) || []}
                      onChange={(e) =>
                        change(
                          'property_ids',
                          Array.from(e.target.selectedOptions).map((o) => o.value),
                        )
                      }
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <small>{fields.property_ids}</small>
                  </label>
                  <div className="catalog-field">
                    <label>Ngày gọi trong tuần</label>
                    <div className="campaigns-days">
                      {['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'].map((day, n) => (
                        <label key={day}>
                          <input
                            type="checkbox"
                            checked={((form.weekdays as number[]) || []).includes(n)}
                            onChange={(e) =>
                              change(
                                'weekdays',
                                e.target.checked
                                  ? [...(form.weekdays as number[]), n]
                                  : (form.weekdays as number[]).filter((x) => x !== n),
                              )
                            }
                          />
                          {day}
                        </label>
                      ))}
                    </div>
                    <small>{fields.weekdays}</small>
                  </div>
                  <label className="catalog-field catalog-field-wide">
                    Lý do thay đổi
                    <input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />
                    <small>Bắt buộc ít nhất 3 ký tự khi sửa chiến dịch đang chạy hoặc đã lên lịch.</small>
                  </label>
                </div>
                <button className="button primary" disabled={busy}>
                  Lưu cấu hình
                </button>
              </fieldset>
            </form>
          )}
          {tab === 1 && (
            <>
              <h2>Chọn đối tượng</h2>
              <p>Điều kiện liên hệ được kiểm tra lại trước khi xếp hàng gọi.</p>
              <div className="catalog-form-grid">
                {Object.entries({
                  temperature: { label: 'Phân loại', choices: ['HOT', 'WARM', 'COLD', 'UNRATED'] },
                  lead_status: {
                    label: 'Trạng thái Lead',
                    choices: ['NEW', 'CONTACTED', 'QUALIFIED', 'FOLLOW_UP', 'CONVERTED', 'LOST'],
                  },
                  source: { label: 'Nguồn', choices: ['Inquiry', 'WebChat', 'Call', 'Manual', 'Import'] },
                }).map(([key, { label, choices }]) => (
                  <label className="catalog-field" key={key}>
                    {label}
                    <select
                      multiple
                      value={(filters[key] as string[]) || []}
                      onChange={(e) => {
                        const values = Array.from(e.target.selectedOptions).map((o) => o.value);
                        setFilters((f) => {
                          const next = { ...f };
                          if (values.length) next[key] = values;
                          else delete next[key];
                          return next;
                        });
                      }}
                    >
                      {choices.map((x) => (
                        <option key={x} value={x}>
                          {audienceLabels[x] || x}
                        </option>
                      ))}
                    </select>
                    <small>Không chọn: tất cả.</small>
                  </label>
                ))}
                {['created_from', 'created_to'].map((k, i) => (
                  <label className="catalog-field" key={k}>
                    Ngày tạo {i ? 'đến' : 'từ'}
                    <input
                      type="date"
                      value={String(filters[k] || '')}
                      onChange={(e) =>
                        setFilters((f) => {
                          const next = { ...f };
                          if (e.target.value) next[k] = e.target.value;
                          else delete next[k];
                          return next;
                        })
                      }
                    />
                  </label>
                ))}
                <label className="catalog-field catalog-field-wide">
                  Lead ID (tối đa 500, phân cách bằng dấu phẩy)
                  <textarea
                    value={leadText}
                    onChange={(e) => {
                      setLeadText(e.target.value);
                      setFilters((f) => {
                        const next = { ...f };
                        const ids = e.target.value.split(/[\s,]+/).filter(Boolean);
                        if (ids.length) next.lead_ids = ids;
                        else delete next.lead_ids;
                        return next;
                      });
                    }}
                  />
                </label>
              </div>
              <div className="campaigns-row">
                <button className="button secondary" disabled={busy} onClick={() => audience()}>
                  Kiểm tra đối tượng
                </button>
                <button
                  className="button primary"
                  disabled={busy || !['DRAFT', 'PAUSED'].includes(c.status)}
                  onClick={() => audience(true)}
                >
                  Lưu đối tượng
                </button>
                <button
                  onClick={() => {
                    setFilters({});
                    setLeadText('');
                    setPreview(null);
                  }}
                >
                  Xóa bộ lọc
                </button>
              </div>
              {preview && (
                <>
                  <div className="catalog-stats">
                    <article>
                      <span>Tổng đối tượng</span>
                      <strong>{preview.total}</strong>
                    </article>
                    <article>
                      <span>Đủ điều kiện</span>
                      <strong>{preview.eligible}</strong>
                    </article>
                    <article>
                      <span>Tạm hoãn</span>
                      <strong>{Object.values(preview.deferred).reduce((a, b) => a + b, 0)}</strong>
                    </article>
                    <article>
                      <span>Bị loại</span>
                      <strong>{Object.values(preview.skipped).reduce((a, b) => a + b, 0)}</strong>
                    </article>
                  </div>
                  <h3>Tạm hoãn</h3>
                  <ul>
                    {Object.entries(preview.deferred).map(([r, n]) => (
                      <li key={r}>
                        {reasonLabels[r] || r}: {n}
                      </li>
                    ))}
                  </ul>
                  <h3>Loại khỏi chiến dịch</h3>
                  <ul>
                    {Object.entries(preview.skipped).map(([r, n]) => (
                      <li key={r}>
                        {reasonLabels[r] || r}: {n}
                      </li>
                    ))}
                  </ul>
                  <div className="campaigns-list">
                    {preview.sample.map((s) => (
                      <div key={s.id} className="campaigns-list-item">
                        <span>
                          {s.full_name} · {s.phone}
                        </span>
                        <small>
                          {s.disposition === 'Deferred' ? 'Tạm hoãn: ' : ''}
                          {s.reason ? reasonLabels[s.reason] || s.reason : 'Đủ điều kiện'}
                        </small>
                      </div>
                    ))}
                  </div>
                </>
              )}
              <CampaignAudienceMatch id={id} onApplied={() => setRev((r) => r + 1)} />
            </>
          )}
          {tab === 2 && <CampaignScripts campaign={c} onSelected={() => setRev((r) => r + 1)} />}
          {tab === 3 && (
            <>
              {scheduler && (
                <p className="campaigns-scheduler" role="status">
                  {scheduler.redis
                    ? `Bộ lập lịch: đang chạy mỗi ${scheduler.repeatEvery / 1000} giây · lần cuối ${scheduler.lastRunAt ? new Date(scheduler.lastRunAt).toLocaleString('vi-VN') : 'chưa chạy'}`
                    : 'Redis chưa khả dụng – dùng tick thủ công'}
                  {scheduler.lastError && ' · Lần chạy cuối gặp lỗi.'}
                </p>
              )}
              <h2>Điều kiện vận hành</h2>
              <p>Kiểm tra sau cùng dựa trên dữ liệu hiện hành khi thực hiện hành động.</p>
              <ul className="campaigns-checklist">
                {Object.entries(checklist).map(([key, ok]) => (
                  <li key={key} className={ok ? 'preflight-met' : 'preflight-unmet'}>
                    {ok ? '✓' : '○'} {reasonLabels[key]}
                    {!ok && <small>{preflightReady ? preflightHelp[key] : 'Đang kiểm tra điều kiện hiện hành…'}</small>}
                  </li>
                ))}
              </ul>
              {missing.length > 0 && (
                <ul role="alert">
                  {missing.map((x) => (
                    <li key={x}>{reasonLabels[x] || x}</li>
                  ))}
                </ul>
              )}
              {c.status_reason && <p>Lý do trạng thái: {c.status_reason}</p>}
              <div className="campaigns-row">
                {(allowed[c.status] || []).map((a) => (
                  <button
                    key={a}
                    className="button secondary"
                    disabled={
                      busy ||
                      (['schedule', 'start', 'resume'].includes(a) && (!runnable || (a === 'schedule' && !futureStart)))
                    }
                    onClick={() => {
                      setAction(a);
                      setReason('');
                    }}
                  >
                    {actions[a]}
                  </button>
                ))}
              </div>
              {!runnable && (
                <p className="campaigns-preflight-note" role="status">
                  Chưa thể lên lịch, bắt đầu hoặc tiếp tục. Hoàn thành các mục cảnh báo phía trên; bạn vẫn có thể hủy
                  chiến dịch.
                </p>
              )}
              {c.status === 'DRAFT' && !futureStart && (
                <p className="campaigns-preflight-note">
                  Để lên lịch, chọn thời gian bắt đầu trong tương lai ở Cấu hình.
                </p>
              )}
              <p>Tạm dừng và hủy chiến dịch giữ nguyên cuộc gọi đang kết nối.</p>
              {action && (
                <CampaignConfirm label={`Xác nhận ${actions[action]}`} onClose={() => setAction('')}>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (await run('/action', { version: c.version, action, reason })) {
                        setAction('');
                        setRev((r) => r + 1);
                      }
                    }}
                  >
                    <h3>Xác nhận {actions[action].toLowerCase()}</h3>
                    <label className="catalog-field">
                      Lý do {action === 'cancel' ? '(bắt buộc)' : '(tùy chọn)'}
                      <textarea
                        required={action === 'cancel'}
                        minLength={action === 'cancel' ? 3 : undefined}
                        value={reason}
                        maxLength={1000}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </label>
                    <div className="campaigns-row">
                      <button type="button" onClick={() => setAction('')}>
                        Quay lại
                      </button>
                      <button className="button primary" disabled={busy}>
                        Xác nhận
                      </button>
                    </div>
                  </form>
                </CampaignConfirm>
              )}
            </>
          )}
          {tab === 4 && (
            <>
              <a className="button secondary" href={`/admin/calls?campaign_id=${id}`}>
                Xem cuộc gọi
              </a>
              <div className="campaigns-row">
                <h2>Theo dõi chiến dịch</h2>
                <button className="button secondary" onClick={() => setRev((r) => r + 1)}>
                  Tải lại
                </button>
              </div>
              {progress ? (
                <>
                  <CampaignCallCosts items={progress.cost_log} />
                  <div className="catalog-stats">
                    {[
                      ['Đối tượng', progress.total],
                      ['Đã kết nối', progress.connected],
                      ['Cuộc gọi hoàn tất', progress.completed],
                      ['Chi phí đã dùng (VND)', progress.cost_spent_vnd],
                    ].map(([label, n]) => (
                      <article key={label}>
                        <span>{label}</span>
                        <strong>{Number(n).toLocaleString('vi-VN')}</strong>
                      </article>
                    ))}
                  </div>
                  <p>
                    Dự phòng: {Number(progress.cost_reserved_vnd).toLocaleString('vi-VN')} VND. Cuộc gọi hoàn tất không
                    tự xác nhận khách hàng quan tâm.
                  </p>
                  <div className="campaigns-breakdowns">
                    {[
                      ['Đối tượng', progress.memberships],
                      ['Công việc gọi', progress.jobs],
                      ['Cuộc gọi', progress.calls],
                    ].map(([title, counts]) => (
                      <section key={String(title)}>
                        <h3>{String(title)}</h3>
                        <ul>
                          {Object.entries(counts).map(([s, n]) => (
                            <li key={s}>
                              {statusLabels[s] || s}: {n}
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                  <h3>Lỗi xử lý</h3>
                  {progress.errors.length ? (
                    progress.errors.map((x) => (
                      <p key={x.id}>
                        {x.id}: {x.error_code || 'Chưa có mã lỗi'}
                      </p>
                    ))
                  ) : (
                    <p>Chưa ghi nhận lỗi.</p>
                  )}
                  <h3>Cần đối soát (quá 15 phút)</h3>
                  {progress.reconciliation.length ? (
                    progress.reconciliation.map((x) => (
                      <p key={x.id}>
                        {x.kind === 'job' ? 'Công việc' : 'Cuộc gọi'} {x.id} · {statusLabels[x.status] || x.status} ·{' '}
                        {new Date(x.updated_at).toLocaleString('vi-VN')}
                      </p>
                    ))
                  ) : (
                    <p>Không có mục cần đối soát.</p>
                  )}
                </>
              ) : (
                <p>Đang tải tiến độ…</p>
              )}
              <CampaignMembers id={id} buckets={progress?.buckets} rev={rev} onChanged={() => setRev((r) => r + 1)} />
            </>
          )}
          {tab === 5 && <CampaignHistory id={id} rev={rev} />}
        </div>
      </section>
    </>
  );
}

export function CampaignDetail({ id }: { id: string }) {
  return <CampaignDetailBase id={id} />;
}
