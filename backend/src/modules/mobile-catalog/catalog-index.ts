import { authClient } from '../auth/session.js';
import { identifyProject, type KnownProject } from './known-projects.js';
import { foldText } from './text.js';

export type CatalogRow = {
  id: string;
  code: string | null;
  name: string;
  location: string;
  description: string;
  property_type: string;
  area: number | null;
  bedrooms: number | null;
  price: number | null;
  currency: string | null;
  transaction_type: string;
  price_period: string | null;
  availability: string | null;
  updated_at: string;
  project_name: string | null;
  subdivision_name: string | null;
  cover_id: string | null;
};

export type IndexedRow = CatalogRow & {
  knownProject: KnownProject | null;
  normalized: string;
  normalizedName: string;
  normalizedLocation: string;
  normalizedDescription: string;
};

const selectColumns = [
  'id',
  'code',
  'name',
  'location',
  'description',
  'property_type',
  'area',
  'bedrooms',
  'price',
  'currency',
  'transaction_type',
  'price_period',
  'availability',
  'updated_at',
  'project_name',
  'subdivision_name',
  'cover_id',
].join(',');

function indexRow(value: Record<string, unknown>) {
  const stringValue = (input: unknown) => (typeof input === 'string' ? input : '');
  const nullableString = (input: unknown) => (input == null ? null : stringValue(input));
  const row = {
    id: String(value.id),
    code: nullableString(value.code),
    name: stringValue(value.name),
    location: stringValue(value.location),
    description: stringValue(value.description),
    property_type: stringValue(value.property_type),
    area: value.area == null ? null : Number(value.area),
    bedrooms: value.bedrooms == null ? null : Number(value.bedrooms),
    price: value.price == null ? null : Number(value.price),
    currency: nullableString(value.currency),
    transaction_type: stringValue(value.transaction_type),
    price_period: nullableString(value.price_period),
    availability: nullableString(value.availability),
    updated_at: stringValue(value.updated_at),
    project_name: nullableString(value.project_name),
    subdivision_name: nullableString(value.subdivision_name),
    cover_id: nullableString(value.cover_id),
  } satisfies CatalogRow;
  const knownProject = identifyProject(row.name, row.location, row.description);
  const normalizedName = foldText(row.name);
  const normalizedLocation = foldText(row.location);
  const normalizedDescription = foldText(row.description.slice(0, 10_000));
  return {
    ...row,
    knownProject,
    normalizedName,
    normalizedLocation,
    normalizedDescription,
    normalized: foldText(
      [row.code, row.name, row.location, knownProject?.name, row.description].filter(Boolean).join(' '),
    ),
  } satisfies IndexedRow;
}

let current: { rows: IndexedRow[]; loadedAt: number } | null = null;
let pending: Promise<IndexedRow[]> | null = null;

async function loadRows() {
  const rows: IndexedRow[] = [];
  for (let page = 0; page < 10; page++) {
    const result = await authClient()
      .from('property_public_catalog')
      .select(selectColumns)
      .order('id')
      .range(page * 1000, page * 1000 + 999);
    if (result.error) throw result.error;
    const data = (result.data || []) as unknown as Record<string, unknown>[];
    rows.push(...data.map(indexRow));
    if (data.length < 1000) break;
  }
  return rows;
}

export async function getCatalog(now = Date.now()) {
  if (current && now - current.loadedAt < 60_000) return current.rows;
  if (!pending) {
    pending = loadRows()
      .then((rows) => {
        current = { rows, loadedAt: Date.now() };
        return rows;
      })
      .finally(() => {
        pending = null;
      });
  }
  try {
    return await pending;
  } catch (error) {
    if (current && now - current.loadedAt < 10 * 60_000) return current.rows;
    throw error;
  }
}

export function resetCatalogIndex() {
  current = null;
  pending = null;
}

export function normalizeCatalogText(value: string) {
  return foldText(value);
}
