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
console.log('SEO/security unit checks passed');
