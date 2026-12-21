import { unstable_rethrow } from 'next/navigation';
import { SystemHome } from '@/components/system-home';
import { publicPageSession } from '@/lib/page-session';
import { readProfile } from '@/lib/page-profile';
import { AiChatPage } from '@/components/ai-chat-provider';
import { absoluteSiteUrl, siteUrl } from '@/lib/site';

const structuredData = [
  {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'TERAVA',
    url: siteUrl(),
    logo: absoluteSiteUrl('/brand/terava-horizontal.png'),
  },
  {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'TERAVA',
    url: siteUrl(),
    potentialAction: {
      '@type': 'SearchAction',
      target: `${siteUrl()}/properties?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  },
];

// The landing page must render for guests even when the session service is unreachable;
// Next's own redirects (expired access → /auth/refresh) still propagate.
const unlessRedirect = (error: unknown) => {
  unstable_rethrow(error);
  return null;
};

export default async function Home() {
  const session = await publicPageSession('/').catch(unlessRedirect);
  const profile = session ? await readProfile().catch(unlessRedirect) : null;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <SystemHome role={session?.role ?? null} name={profile?.name} />
      <AiChatPage ownerKey={session?.user.id ?? 'guest'} signedIn={session?.role === 'User'} />
    </>
  );
}
