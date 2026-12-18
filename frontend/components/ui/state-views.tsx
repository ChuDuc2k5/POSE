'use client';

import type { ReactNode } from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';

export function SkeletonBlock({
  lines = 3,
  compact = false,
  label = 'Đang tải dữ liệu…',
}: {
  lines?: number;
  compact?: boolean;
  label?: string;
}) {
  return (
    <div className={`terava-skeleton-panel${compact ? ' is-compact' : ''}`} role="status" aria-live="polite">
      <span className="profile-sr-only">{label}</span>
      {Array.from({ length: lines }, (_, index) => (
        <span
          key={index}
          className="terava-skeleton-line"
          style={{ width: index === 0 ? '42%' : index === lines - 1 ? '68%' : '100%' }}
        />
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="terava-state-card" role="status">
      <span className="terava-state-icon" aria-hidden="true">
        {icon || <Inbox size={22} strokeWidth={1.75} />}
      </span>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action && <div className="terava-state-actions">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = 'Không thể tải dữ liệu',
  message,
  onRetry,
  retryLabel = 'Thử lại',
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="terava-state-card is-error" role="alert">
      <span className="terava-state-icon is-error" aria-hidden="true">
        <AlertCircle size={22} strokeWidth={1.75} />
      </span>
      <h3>{title}</h3>
      <p>{message}</p>
      {onRetry && (
        <div className="terava-state-actions">
          <button type="button" className="button secondary" onClick={onRetry}>
            <RefreshCw size={15} strokeWidth={1.75} />
            {retryLabel}
          </button>
        </div>
      )}
    </div>
  );
}
