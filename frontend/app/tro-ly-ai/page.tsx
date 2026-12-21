import type { Metadata } from 'next';
import { AiChatPage } from '@/components/ai-chat-provider';
import { SiteHeader } from '@/components/site-header';
import { publicPageSession } from '@/lib/page-session';
import { backendFetch } from '@/lib/backend';
import { uuidPattern } from '@/lib/catalog';

export const metadata: Metadata = {
  title: 'Trợ lý AI TERAVA | Tìm bất động sản',
  description: 'Trò chuyện với trợ lý AI TERAVA để tìm bất động sản phù hợp.',
  alternates: { canonical: '/tro-ly-ai' },
};

export default async function AiChatPageRoute({
  searchParams,
}: {
  searchParams: Promise<{ property_id?: string | string[] }>;
}) {
  const id = (await searchParams).property_id;
  const property =
    typeof id === 'string' && uuidPattern.test(id)
      ? await backendFetch(`/api/catalog/properties/${id}`)
          .then((response) => (response.ok ? response.json() : null))
          .catch(() => null)
      : null;
  const session = await publicPageSession('/tro-ly-ai');
  const role = session?.role ?? null;
  return (
    <>
      <SiteHeader role={role} />
      <AiChatPage
        ownerKey={session?.user.id ?? 'guest'}
        signedIn={role === 'User'}
        propertyId={property?.item?.id}
        propertyName={property?.item?.name}
      />
    </>
  );
}
