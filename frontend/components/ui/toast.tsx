'use client';

import { useSyncExternalStore } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'info';
export type ToastItem = {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
};

type Listener = () => void;

const EMPTY_TOASTS: ToastItem[] = [];
let queue: ToastItem[] = EMPTY_TOASTS;
const listeners = new Set<Listener>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return queue;
}

function getServerSnapshot() {
  return EMPTY_TOASTS;
}

export function pushToast(input: { tone?: ToastTone; title: string; description?: string; durationMs?: number }) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const item: ToastItem = {
    id,
    tone: input.tone ?? 'info',
    title: input.title,
    description: input.description,
  };
  queue = [...queue.slice(-3), item];
  emit();
  const duration = input.durationMs ?? 4200;
  if (duration > 0) {
    setTimeout(() => dismissToast(id), duration);
  }
  return id;
}

export function dismissToast(id: string) {
  queue = queue.filter((item) => item.id !== id);
  emit();
}

export function ToastViewport() {
  const items = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  if (!items.length) return null;

  return (
    <div className="terava-toast-viewport" aria-live="polite" aria-label="Thông báo hệ thống">
      {items.map((item) => (
        <div
          key={item.id}
          className={`terava-toast is-${item.tone}`}
          role={item.tone === 'error' ? 'alert' : 'status'}
        >
          <span className="terava-toast-icon" aria-hidden="true">
            {item.tone === 'success' ? (
              <CheckCircle2 size={18} strokeWidth={1.75} />
            ) : item.tone === 'error' ? (
              <AlertCircle size={18} strokeWidth={1.75} />
            ) : (
              <Info size={18} strokeWidth={1.75} />
            )}
          </span>
          <div className="terava-toast-body">
            <strong>{item.title}</strong>
            {item.description && <p>{item.description}</p>}
          </div>
          <button
            type="button"
            className="terava-toast-close"
            onClick={() => dismissToast(item.id)}
            aria-label="Đóng thông báo"
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
