export const publicSitemapPaths = ['/', '/properties', '/tro-ly-ai', '/terms', '/consultation'] as const;

export async function publishedPropertyIds(fetcher: typeof fetch = fetch): Promise<string[]> {
  try {
    const response = await fetcher(
      `${process.env.BACKEND_URL || 'http://127.0.0.1:3001'}/api/catalog/search?page=1&pageSize=1000`,
      { signal: AbortSignal.timeout(5000), next: { revalidate: 3600 } } as RequestInit,
    );
    if (!response.ok) return [];
    const data = (await response.json()) as { items?: Array<{ id?: string; publication?: string }> };
    return (data.items || [])
      .filter((item) => item.id && (!item.publication || item.publication === 'Published'))
      .map((item) => item.id as string);
  } catch {
    return [];
  }
}
