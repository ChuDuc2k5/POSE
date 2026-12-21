export const publicSitemapPaths = ['/', '/properties', '/tro-ly-ai', '/terms'] as const;

// The public catalogue answers at most 50 items per page.
const pageSize = 50;
const maxPages = 40;

type CatalogPage = { items?: Array<{ id?: string; publication?: string }>; total?: number };

export async function publishedPropertyIds(fetcher: typeof fetch = fetch): Promise<string[]> {
  const backend = process.env.BACKEND_URL || 'http://127.0.0.1:3001';
  const ids: string[] = [];
  try {
    for (let page = 1; page <= maxPages; page += 1) {
      const response = await fetcher(`${backend}/api/catalog/properties?page=${page}&pageSize=${pageSize}`, {
        signal: AbortSignal.timeout(5000),
        next: { revalidate: 3600 },
      } as RequestInit);
      if (!response.ok) break;
      const data = (await response.json()) as CatalogPage;
      const items = data.items || [];
      for (const item of items)
        if (item.id && (!item.publication || item.publication === 'Published')) ids.push(item.id);
      if (items.length < pageSize || (typeof data.total === 'number' && page * pageSize >= data.total)) break;
    }
  } catch {
    // A partial list is still a valid sitemap; the static pages are always listed.
  }
  return ids;
}
