import { backendFetch } from '@/lib/backend';
import { notFound } from 'next/navigation';
import { publicPageSession } from '@/lib/page-session';
import { uuidPattern } from '@/lib/catalog';
import { PropertyDetail } from '@/components/property-detail';
import type { PublicProperty } from '@/lib/discovery';
import { AiChatPage } from '@/components/ai-chat-provider';
import { PropertyCard } from '@/components/property-card';
import type { Metadata } from 'next';
import { siteUrl } from '@/lib/site';
import { cache } from 'react';

type PublicMedia = {
  id: string;
  name: string;
  media_type: 'Image' | 'Document';
  sort_order: number;
  visible?: boolean;
  removed?: boolean;
  url?: string;
};

const getProperty = cache(async (id: string) => {
  const response = await backendFetch(`/api/catalog/properties/${id}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Chưa thể tải chi tiết sản phẩm.');
  return (await response.json()) as { item: PublicProperty; media: PublicMedia[] };
});

function SimilarProperties({ items }: { items: PublicProperty[] }) {
  if (!items.length) return null;
  return (
    <section className="container property-similar property-content-panel">
      <h2>Căn tương tự</h2>
      <div className="discovery-product-grid">
        {items.slice(0, 4).map((item) => (
          <PropertyCard key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const fallback: Metadata = {
    title: 'Chi tiết bất động sản | TERAVA',
    alternates: { canonical: `/properties/${id}` },
  };
  if (!uuidPattern.test(id)) return fallback;
  try {
    const property = await getProperty(id);
    if (!property) return fallback;
    const { item, media } = property;
    const cover = Array.isArray(media)
      ? media.find((entry) => entry.media_type === 'Image' && entry.visible !== false && !entry.removed)
      : undefined;
    const image = cover
      ? { url: `${siteUrl()}/api/catalog/media/${cover.id}?public=true`, alt: item.name }
      : { url: `${siteUrl()}/opengraph-image`, width: 1200, height: 630, alt: 'TERAVA Real Estate' };
    return {
      title: `${item.name} | TERAVA`,
      description: typeof item.description === 'string' ? item.description.slice(0, 160) : undefined,
      alternates: { canonical: `/properties/${id}` },
      openGraph: {
        title: `${item.name} | TERAVA`,
        description: typeof item.description === 'string' ? item.description.slice(0, 160) : undefined,
        url: `${siteUrl()}/properties/${id}`,
        images: [image],
      },
    };
  } catch {
    return fallback;
  }
}
export default async function PropertyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  if (!uuidPattern.test(id)) notFound();
  const property = await getProperty(id);
  if (!property) notFound();
  const { item, media } = property;
  const similar = await backendFetch(`/api/properties/${id}/similar`)
    .then(async (response) => (response.ok ? (await response.json()).items || [] : []))
    .catch(() => []);
  const session = await publicPageSession(`/properties/${id}`);
  const role = session?.role ?? null;
  return (
    <>
      <PropertyDetail
        returnTo={(await searchParams).returnTo as string | undefined}
        item={item as PublicProperty}
        media={media}
        role={role}
      />
      <SimilarProperties items={similar as PublicProperty[]} />
      <AiChatPage
        ownerKey={session?.user.id ?? 'guest'}
        signedIn={role === 'User'}
        propertyId={id}
        propertyName={item.name}
      />
    </>
  );
}
