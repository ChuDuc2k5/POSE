import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Brand } from '@/components/brand';
import { LeadBehaviorSettings } from '@/components/lead-behavior-settings';
import { MarketingEmailSettings } from '@/components/marketing-email-settings';
import { requirePageSession } from '@/lib/page-session';

export const metadata: Metadata = {
  title: 'Cài đặt quyền riêng tư | TERAVA',
  robots: { index: false, follow: false },
};

export default async function AccountPrivacyPage() {
  await requirePageSession('/account/privacy', ['User']);

  return (
    <main className="profile-page">
      <header className="profile-header">
        <div className="profile-container">
          <Brand light={false} href="/" />
          <Link href="/account" className="profile-home-link">
            <ArrowLeft size={16} aria-hidden="true" /> Về hồ sơ
          </Link>
        </div>
      </header>
      <div className="profile-container profile-body">
        <div className="profile-page-title">
          <h1>Cài đặt quyền riêng tư</h1>
        </div>
        <LeadBehaviorSettings />
        <MarketingEmailSettings />
      </div>
    </main>
  );
}
