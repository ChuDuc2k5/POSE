'use client';
import Link from 'next/link';
import { useState } from 'react';

// Opening the link never unsubscribes by itself: mail scanners prefetch links.
export function UnsubscribeForm({ token }: { token: string }) {
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');

  async function confirm() {
    setState('saving');
    try {
      const response = await fetch('/api/marketing/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      setState(response.ok ? 'done' : 'error');
    } catch {
      setState('error');
    }
  }

  if (!token) return <p>Liên kết hủy nhận email không hợp lệ.</p>;
  if (state === 'done')
    return (
      <>
        <p>Bạn đã hủy nhận email gợi ý. Bạn có thể bật lại bất cứ lúc nào trong Cài đặt quyền riêng tư.</p>
        <Link href="/account/privacy" className="button primary">
          Mở cài đặt quyền riêng tư
        </Link>
      </>
    );
  return (
    <>
      <p>TERAVA sẽ ngừng gửi email gợi ý căn mới, căn giảm giá và bản tin hằng tuần tới địa chỉ này.</p>
      {state === 'error' && <p role="alert">Chưa thể hủy nhận email. Vui lòng thử lại.</p>}
      <button type="button" className="button primary" disabled={state === 'saving'} onClick={() => void confirm()}>
        {state === 'saving' ? 'Đang xử lý…' : 'Xác nhận hủy nhận email'}
      </button>
    </>
  );
}
