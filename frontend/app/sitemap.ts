import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site';
import { publishedPropertyIds, publicSitemapPaths } from '@/lib/sitemap-data';

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const urls = publicSitemapPaths.map((path) => ({ url: `${siteUrl()}${path}`, changeFrequency: 'daily' as const }));
  const details = (await publishedPropertyIds()).map((id) => ({
    url: `${siteUrl()}/properties/${id}`,
    changeFrequency: 'daily' as const,
  }));
  return [...urls, ...details];
}
