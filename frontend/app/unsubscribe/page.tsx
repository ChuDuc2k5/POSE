import type { Metadata } from 'next';
import { UnsubscribeForm } from './unsubscribe-form';

export const metadata: Metadata = {
  title: 'Hủy nhận email gợi ý | TERAVA',
  robots: { index: false, follow: false },
};

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <main className="account-page">
      <section className="account-card">
        <span className="eyebrow">EMAIL GỢI Ý</span>
        <h1>Hủy nhận email gợi ý bất động sản</h1>
        <UnsubscribeForm token={typeof token === 'string' ? token : ''} />
      </section>
    </main>
  );
}
