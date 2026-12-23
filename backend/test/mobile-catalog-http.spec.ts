import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import 'reflect-metadata';
import { PATH_METADATA } from '@nestjs/common/constants.js';

const getCatalogMock = vi.hoisted(() => vi.fn());
const authClientMock = vi.hoisted(() => vi.fn());
const authenticatedSessionMock = vi.hoisted(() => vi.fn());
vi.mock('../src/modules/mobile-catalog/catalog-index.js', () => ({ getCatalog: getCatalogMock }));
vi.mock('../src/modules/auth/session.js', () => ({
  authClient: authClientMock,
  authenticatedSession: authenticatedSessionMock,
}));

import { detail, home, search, suggest } from '../src/modules/mobile-catalog/catalogue.handlers.js';
import { appointmentSlots } from '../src/modules/mobile-catalog/slots.handlers.js';
import { CatalogController } from '../src/modules/catalog/catalog.controller.js';
import { MobileCatalogController } from '../src/modules/mobile-catalog/mobile-catalog.controller.js';

const id = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const row = (value = id, overrides: Record<string, unknown> = {}) => ({
  id: value,
  code: 'P-001',
  name: 'Căn hộ hồ bơi Quận 7',
  location: 'Quận 7, Thành phố Hồ Chí Minh',
  description: 'Căn hộ 2PN2wc, hướng Nam, nội thất cơ bản.',
  property_type: 'Apartment',
  area: 70,
  bedrooms: 2,
  price: 2_000_000,
  currency: 'VND',
  transaction_type: 'Sale',
  price_period: 'Total',
  availability: 'Available',
  updated_at: '2026-12-20T00:00:00Z',
  project_name: null,
  subdivision_name: null,
  cover_id: null,
  knownProject: null,
  normalized: 'p 001 can ho ho boi quan 7 quan 7 thanh pho ho chi minh can ho 2pn2wc huong nam noi that co ban',
  normalizedName: 'can ho ho boi quan 7',
  normalizedLocation: 'quan 7 thanh pho ho chi minh',
  normalizedDescription: 'can ho 2pn2wc huong nam noi that co ban',
  ...overrides,
});

const request = (url: string) => ({ nextUrl: new URL(`http://localhost${url}`) }) as never;
const json = async (response: Response) => response.json() as Promise<Record<string, any>>;

describe('mobile catalogue HTTP handlers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCatalogMock.mockResolvedValue([
      row(),
      row(otherId, { name: 'Căn hộ khác', updated_at: '2026-12-19T00:00:00Z', price: null }),
    ]);
  });

  it('returns home without source or revision columns', async () => {
    const body = await json(await home());
    expect(body.total).toBe(2);
    expect(body.latest).toHaveLength(2);
    expect(JSON.stringify(body)).not.toMatch(/revision|source/);
  });

  it('does not repeat the newest listings in the rent row', async () => {
    getCatalogMock.mockResolvedValue(
      Array.from({ length: 12 }, (_, index) =>
        row(`rent-${index}`, {
          transaction_type: 'Rent',
          updated_at: new Date(Date.UTC(2026, 11, 20 - index)).toISOString(),
        }),
      ),
    );
    const body = await json(await home());
    expect(body.latest).toHaveLength(8);
    expect(body.rent.map((value: { id: string }) => value.id)).toEqual(['rent-8', 'rent-9', 'rent-10', 'rent-11']);
  });

  it('validates search, folds accents, pages, and sorts null prices last', async () => {
    const invalid = await json(await search(request('/mobile/catalog/search?types=Nope')));
    expect(invalid.code).toBe('INVALID_FILTER');
    const result = await json(
      await search(request('/mobile/catalog/search?q=can%20ho&sort=priceAsc&page=1&pageSize=1')),
    );
    expect(result.total).toBe(2);
    expect(result.pageSize).toBe(1);
    expect(result.items[0].id).toBe(id);
    expect(JSON.stringify(result)).not.toMatch(/revision|source|description/);
  });

  it('suggests an own area with the count of every listing there', async () => {
    const body = await json(await suggest(request('/mobile/catalog/suggest?q=quan%207')));
    expect(body.areas[0]).toEqual({ name: 'Quận 7', total: 2 });
    expect(body.properties[0].id).toBe(id);
  });

  it('returns all six details, array amenities, project area, and public media', async () => {
    const media = [
      { id: 'm1', name: 'cover', media_type: 'Image', sort_order: 0 },
      { id: 'd1', name: 'deed', media_type: 'Document', sort_order: 1 },
    ];
    const mediaQuery = {
      select() {
        return mediaQuery;
      },
      eq() {
        return mediaQuery;
      },
      order() {
        return { order: () => Promise.resolve({ data: media, error: null }) };
      },
    };
    authClientMock.mockReturnValue({ from: () => mediaQuery });
    const body = await json(
      await detail(request(`/mobile/catalog/properties/${id}`), { params: Promise.resolve({ id }) }),
    );
    expect(Object.keys(body.details).sort()).toEqual([
      'bathrooms',
      'direction',
      'floor',
      'floors',
      'furniture',
      'legal',
    ]);
    expect(Array.isArray(body.amenities)).toBe(true);
    expect(body.media[0]).toEqual({ id: 'm1', name: 'cover', sort_order: 0 });
    expect(body.documents[0]).toEqual({ id: 'd1', name: 'deed' });
  });

  it('returns 404 for an invalid or missing property and 503 without database internals', async () => {
    expect(
      (await detail(request('/mobile/catalog/properties/nope'), { params: Promise.resolve({ id: 'nope' }) })).status,
    ).toBe(404);
    getCatalogMock.mockResolvedValue([]);
    expect(
      (await detail(request(`/mobile/catalog/properties/${id}`), { params: Promise.resolve({ id }) })).status,
    ).toBe(404);
    getCatalogMock.mockRejectedValue(new Error('secret database detail'));
    const body = await json(
      await detail(request(`/mobile/catalog/properties/${id}`), { params: Promise.resolve({ id }) }),
    );
    expect(body.code).toBe('CATALOG_UNAVAILABLE');
    expect(JSON.stringify(body)).not.toContain('secret database detail');
  });
});

describe('mobile appointment slots', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T02:00:00.000Z'));
    vi.clearAllMocks();
    authenticatedSessionMock.mockResolvedValue({ access: 'access', role: 'User' });
    authClientMock.mockReturnValue({
      rpc: vi.fn().mockResolvedValue({
        data: { sales: [{ id: 's1', full_name: 'Sales One', reason: 'Area', recommended: true }] },
        error: null,
      }),
    });
  });
  afterEach(() => vi.useRealTimers());

  it('enforces 401/403 and returns ten one-hour slots with optional sales', async () => {
    authenticatedSessionMock.mockResolvedValueOnce(null);
    expect(
      (await appointmentSlots(request(`/mobile/appointments/slots?property_id=${id}&date=2026-12-23`))).status,
    ).toBe(401);
    authenticatedSessionMock.mockResolvedValueOnce({ access: 'access', role: 'Sales' });
    expect(
      (await appointmentSlots(request(`/mobile/appointments/slots?property_id=${id}&date=2026-12-23`))).status,
    ).toBe(403);
    const body = await json(
      await appointmentSlots(request(`/mobile/appointments/slots?property_id=${id}&date=2026-12-23`)),
    );
    expect(body.slots).toHaveLength(10);
    expect(body.slots[0].end).not.toBe(body.slots[0].start);
    const selected = await json(
      await appointmentSlots(
        request(
          `/mobile/appointments/slots?property_id=${id}&date=2026-12-23&start=${encodeURIComponent(body.slots[0].start)}`,
        ),
      ),
    );
    expect(selected.sales[0].name).toBe('Sales One');
  });

  it('maps a property-not-found RPC error to 404 and rejects dates outside thirty days', async () => {
    authClientMock.mockReturnValue({ rpc: vi.fn().mockResolvedValue({ data: null, error: { code: 'P0002' } }) });
    expect(
      (await appointmentSlots(request(`/mobile/appointments/slots?property_id=${id}&date=2026-12-23`))).status,
    ).toBe(404);
    expect(
      (await appointmentSlots(request(`/mobile/appointments/slots?property_id=${id}&date=2027-02-01`))).status,
    ).toBe(400);
  });

  it('rejects slots before 13:30 Vietnam time without calling the RPC', async () => {
    vi.setSystemTime(new Date('2026-12-23T05:30:00.000Z'));
    const rpc = vi.fn().mockResolvedValue({
      data: { sales: [{ id: 's1', full_name: 'Sales One', reason: 'Area', recommended: true }] },
      error: null,
    });
    authClientMock.mockReturnValue({ rpc });

    const body = await json(
      await appointmentSlots(request(`/mobile/appointments/slots?property_id=${id}&date=2026-12-23`)),
    );
    expect(body.slots.slice(0, 6).every((slot: { available: boolean }) => !slot.available)).toBe(true);
    expect(body.slots.slice(6).every((slot: { available: boolean }) => slot.available)).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(4);
    expect(rpc.mock.calls.map((call) => call[1].p_start)).toEqual([
      '2026-12-23T07:00:00.000Z',
      '2026-12-23T08:00:00.000Z',
      '2026-12-23T09:00:00.000Z',
      '2026-12-23T10:00:00.000Z',
    ]);
  });
});

describe('mobile catalogue route boundary', () => {
  it('keeps existing catalogue routes and adds only the declared mobile routes', () => {
    const oldRoutes = [
      'catalog/projects',
      'catalog/properties',
      'catalog/search',
      'catalog/properties/:id',
      'catalog/properties/:id/view',
      'properties/:id/similar',
      'catalog/media/:id',
      'admin/catalog/:kind',
      'admin/catalog/:kind/:id',
      'admin/catalog/properties/:id/media',
    ];
    const oldActual = Object.getOwnPropertyNames(CatalogController.prototype)
      .filter((name) => name !== 'constructor')
      .map((name) => Reflect.getMetadata(PATH_METADATA, CatalogController.prototype[name as keyof CatalogController]))
      .filter(Boolean);
    expect(oldRoutes.every((route) => oldActual.includes(route))).toBe(true);

    const mobileActual = Object.getOwnPropertyNames(MobileCatalogController.prototype)
      .filter((name) => name !== 'constructor')
      .map((name) =>
        Reflect.getMetadata(PATH_METADATA, MobileCatalogController.prototype[name as keyof MobileCatalogController]),
      )
      .filter(Boolean);
    expect(mobileActual.sort((a, b) => a.localeCompare(b))).toEqual([
      'mobile/appointments/slots',
      'mobile/catalog/home',
      'mobile/catalog/properties/:id',
      'mobile/catalog/search',
      'mobile/catalog/suggest',
    ]);
  });
});
