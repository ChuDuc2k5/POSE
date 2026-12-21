import assert from 'node:assert/strict';
import { contentSecurityPolicy } from '../lib/security.ts';
import { publishedPropertyIds } from '../lib/sitemap-data.ts';

process.env.NEXT_PUBLIC_API_URL = 'https://api.example.test';
const productionCsp = contentSecurityPolicy(false);
assert.match(productionCsp, /default-src 'self'/);
assert.match(productionCsp, /connect-src 'self' https:\/\/api\.example\.test wss:\/\/api\.example\.test/);
assert.doesNotMatch(productionCsp, /unsafe-eval/);
assert.match(contentSecurityPolicy(true), /unsafe-eval/);

const fallback = await publishedPropertyIds(async () => {
  throw new Error('backend unavailable');
});
assert.deepEqual(fallback, []);

const ids = await publishedPropertyIds(
  async () =>
    new Response(
      JSON.stringify({
        items: [
          { id: 'published', publication: 'Published' },
          { id: 'draft', publication: 'Draft' },
        ],
      }),
      {
        status: 200,
      },
    ),
);
assert.deepEqual(ids, ['published']);

const requested = [];
const paged = await publishedPropertyIds(async (url) => {
  requested.push(String(url));
  const page = Number(new URL(String(url)).searchParams.get('page'));
  const count = page === 1 ? 50 : 3;
  const items = Array.from({ length: count }, (_, index) => ({ id: `p${page}-${index}`, publication: 'Published' }));
  return new Response(JSON.stringify({ items, total: 53 }), { status: 200 });
});
assert.equal(paged.length, 53);
assert.equal(requested.length, 2);
assert.match(requested[0], /\/api\/catalog\/properties\?page=1&pageSize=50$/);
console.log('SEO/security unit checks passed');
