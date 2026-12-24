import type { Metadata } from 'next';
import './globals.css';
import './pose.css';
import './account-ui.css';
import './catalog.css';
import './customer.css';
import './discovery.css';
import './ai-agent.css';
import './campaigns.css';
import './calls.css';
import './search-filters.css';
import './terava-theme.css';
import { cookies } from 'next/headers';
import { authenticatedSession, ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/page-session';
import { AiChatProvider } from '@/components/ai-chat-provider';
import { EmailSession } from '@/components/email-session';
import { ToastViewport } from '@/components/ui/toast';
import { Be_Vietnam_Pro, JetBrains_Mono } from 'next/font/google';
import { siteUrl, absoluteSiteUrl } from '@/lib/site';

const title = 'TERAVA Real Estate | Nền tảng bất động sản, dữ liệu & AI';
const description =
  'TERAVA Real Estate kết nối danh mục bất động sản cao cấp, khách hàng và đội ngũ tư vấn trong một không gian làm việc thống nhất.';

const beVietnamPro = Be_Vietnam_Pro({
  variable: '--font-ui',
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  variable: '--font-code',
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600'],
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(`${siteUrl()}/`),
  title,
  description,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    locale: 'vi_VN',
    siteName: 'TERAVA',
    title,
    description,
    url: siteUrl(),
    images: [{ url: absoluteSiteUrl('/og/terava-og.png'), width: 1200, height: 630, alt: 'TERAVA bất động sản và AI' }],
  },
  twitter: { card: 'summary_large_image', title, description, images: [absoluteSiteUrl('/og/terava-og.png')] },
  icons: {
    icon: [
      { url: '/brand/favicon.svg', type: 'image/svg+xml' },
      { url: '/brand/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/brand/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    ],
    apple: [{ url: '/brand/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  const jar = await cookies();
  // The layout must render even when the backend is asleep, or no error page could.
  const ownerKey =
    jar.has(ACCESS_COOKIE) || jar.has(REFRESH_COOKIE)
      ? await authenticatedSession().then(
          (session) => session?.user.id ?? 'guest',
          () => undefined,
        )
      : 'guest';
  const fontClasses = [beVietnamPro.variable, jetbrainsMono.variable].join(' ');
  return (
    <html lang="vi" className={`h-full antialiased ${fontClasses}`}>
      <body className="min-h-full flex flex-col">
        <EmailSession />
        <AiChatProvider ownerKey={ownerKey}>{children}</AiChatProvider>
        <ToastViewport />
      </body>
    </html>
  );
}
