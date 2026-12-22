import { beforeEach, describe, expect, it, vi } from 'vitest';

const authClientMock = vi.hoisted(() => vi.fn());
vi.mock('../src/modules/auth/session.js', () => ({ authClient: authClientMock }));

import { getCatalog, resetCatalogIndex } from '../src/modules/mobile-catalog/catalog-index.js';

const row = (id: string) => ({
  id,
  code: `P-${id}`,
  name: 'Căn hộ thử nghiệm',
  location: 'Quận 7, Thành phố Hồ Chí Minh',
  description: 'Mô tả thử nghiệm đủ dài cho listing công khai.',
  property_type: 'Apartment',
  area: 50,
  bedrooms: 2,
  price: 1_000_000,
  currency: 'VND',
  transaction_type: 'Sale',
  price_period: 'Total',
  availability: 'Available',
  updated_at: '2026-12-20T00:00:00Z',
  project_name: null,
  subdivision_name: null,
  cover_id: null,
});

function client(pages: Array<{ data: unknown[]; error: unknown }>) {
  let index = 0;
  authClientMock.mockReturnValue({
    from: () => ({
      select: () => ({
        order: () => ({
          range: () => Promise.resolve(pages[Math.min(index++, pages.length - 1)]),
        }),
      }),
    }),
  });
}

describe('mobile catalogue index cache', () => {
  beforeEach(() => {
    resetCatalogIndex();
    authClientMock.mockReset();
  });

  it('loads pages of 1000 rows and stops at the short page', async () => {
    client([
      { data: Array.from({ length: 1000 }, (_, index) => row(String(index))), error: null },
      { data: [row('last')], error: null },
    ]);
    expect((await getCatalog()).length).toBe(1001);
    expect(authClientMock).toHaveBeenCalledTimes(2);
  });

  it('shares one load between simultaneous requests', async () => {
    let resolve: ((value: { data: unknown[]; error: null }) => void) | undefined;
    authClientMock.mockReturnValue({
      from: () => ({
        select: () => ({ order: () => ({ range: () => new Promise((done) => (resolve = done)) }) }),
      }),
    });
    const first = getCatalog();
    const second = getCatalog();
    resolve?.({ data: [row('one')], error: null });
    await expect(first).resolves.toHaveLength(1);
    await expect(second).resolves.toHaveLength(1);
    expect(authClientMock).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed load', async () => {
    client([{ data: [], error: { code: 'TEMPORARY' } }]);
    await expect(getCatalog()).rejects.toBeTruthy();
    client([{ data: [row('recovered')], error: null }]);
    await expect(getCatalog()).resolves.toHaveLength(1);
  });

  it('uses a successful result for up to ten minutes after a refresh failure', async () => {
    client([{ data: [row('stable')], error: null }]);
    const loaded = await getCatalog();
    client([{ data: [], error: { code: 'TEMPORARY' } }]);
    await expect(getCatalog(Date.now() + 61_000)).resolves.toEqual(loaded);
  });
});
