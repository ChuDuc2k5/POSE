import { getCatalog, type IndexedRow } from './catalog-index.js';
import { knownProjects, projectMatchesQuery } from './known-projects.js';
import { areaName, hasFoldedPrefix, hasFoldedWord, foldText } from './text.js';
import { parseListingDetails } from './listing-details.js';

export const outputFields = [
  'id',
  'code',
  'name',
  'location',
  'project_name',
  'subdivision_name',
  'property_type',
  'transaction_type',
  'price_period',
  'price',
  'currency',
  'area',
  'bedrooms',
  'availability',
  'updated_at',
  'cover_id',
] as const;

/** Read once per cached listing: a search checks every row. */
const detailsByRow = new WeakMap<IndexedRow, ReturnType<typeof parseListingDetails>>();

function listingDetails(row: IndexedRow) {
  let details = detailsByRow.get(row);
  if (!details) {
    details = parseListingDetails(row.name, row.description, row.property_type);
    detailsByRow.set(row, details);
  }
  return details;
}

export type OutputItem = Record<(typeof outputFields)[number] | 'bathrooms' | 'direction' | 'description', unknown>;

export function item(row: IndexedRow, withDescription = false): OutputItem {
  const details = listingDetails(row);
  const result = {} as OutputItem;
  for (const field of outputFields) result[field] = row[field];
  result.bathrooms = details.bathrooms;
  result.direction = details.direction;
  if (withDescription) result.description = row.description;
  return result;
}

export function exactDistrict(query: string) {
  const match = query.match(/^(?:quan|q)\s*\.?\s*(\d+)$/u);
  return match ? Number(match[1]) : null;
}

function districtMatches(text: string, district: number) {
  return numberedAreaMatches(text, 'quan|q', String(district));
}

function numberedAreaMatches(text: string, unit: string, number: string) {
  return new RegExp(`(?:^|[^\\p{L}\\p{N}_])(?:${unit})\\s*\\.?\\s*0?${number}(?=$|[^\\p{L}\\p{N}_])`, 'u').test(text);
}

export function wordsMatch(text: string, query: string) {
  // "quan 1" and "phuong 1" stay together, so they never match "quan 10" or "1 phong ngu".
  const numbered: Array<[string, string]> = [];
  const rest = query.replace(
    /(?:^|\s)(quan|q|phuong|p)\s*\.?\s*0?(\d{1,2})(?=\s|$)/gu,
    (_match, unit: string, number: string) => {
      numbered.push([unit.startsWith('q') ? 'quan|q' : 'phuong|p', number]);
      return ' ';
    },
  );
  return (
    numbered.every(([unit, number]) => numberedAreaMatches(text, unit, number)) &&
    rest
      .split(/\s+/u)
      .filter(Boolean)
      .every((word) => hasFoldedPrefix(text, word))
  );
}

export function queryMatches(row: IndexedRow, query: string) {
  const folded = foldText(query);
  if (!folded) return true;
  if (exactDistrict(folded) !== null) return districtMatches(row.normalized, exactDistrict(folded)!);
  return wordsMatch(row.normalized, folded);
}

export function locationMatches(row: IndexedRow, query: string) {
  const folded = foldText(query);
  const ownArea = foldText(areaName(row.location));
  if (ownArea === folded) return true;
  return wordsMatch(row.normalizedLocation, folded);
}

function phraseInName(row: IndexedRow, query: string) {
  return row.normalizedName.includes(query);
}

export function relevance(row: IndexedRow, query: string) {
  if (!query) return 0;
  if (phraseInName(row, query)) return 500;
  const words = query.split(/\s+/u).filter(Boolean);
  if (words.every((word) => hasFoldedWord(row.normalizedName, word))) return 400;
  if (row.code && wordsMatch(foldText(row.code), query)) return 350;
  if (wordsMatch(row.normalizedLocation, query)) return 300;
  if (row.knownProject && projectMatchesQuery(row.knownProject, query)) return 280;
  return 100;
}

export function compareNewest(a: IndexedRow, b: IndexedRow) {
  const time = Date.parse(b.updated_at) - Date.parse(a.updated_at);
  return (Number.isNaN(time) ? 0 : time) || a.id.localeCompare(b.id);
}

export function compareItems(a: IndexedRow, b: IndexedRow, sort: string, query: string) {
  if (sort === 'relevance') return relevance(b, query) - relevance(a, query) || compareNewest(a, b);
  if (sort === 'newest') return compareNewest(a, b);
  const field = sort.startsWith('price') ? 'price' : 'area';
  const direction = sort.endsWith('Asc') ? 1 : -1;
  const av = a[field];
  const bv = b[field];
  if (av == null && bv != null) return 1;
  if (av != null && bv == null) return -1;
  if (av != null && bv != null && av !== bv) return (av - bv) * direction;
  return compareNewest(a, b);
}

export function commonArea(rows: IndexedRow[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const area = areaName(row.location);
    if (area) counts.set(area, (counts.get(area) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || null;
}

export function filterRows(rows: IndexedRow[], parsed: ReturnType<typeof import('./search-params.js').parseSearch>) {
  let matches = rows;
  if (parsed.q) matches = matches.filter((row) => queryMatches(row, parsed.q));
  if (parsed.location) {
    // An area picked from the suggestions means exactly that area.
    const folded = foldText(parsed.location);
    const own = rows.some((row) => foldText(areaName(row.location)) === folded);
    matches = matches.filter((row) =>
      own ? foldText(areaName(row.location)) === folded : locationMatches(row, parsed.location),
    );
  }
  if (parsed.types.length) matches = matches.filter((row) => parsed.types.includes(row.property_type));
  if (parsed.project) matches = matches.filter((row) => row.knownProject?.id === parsed.project);
  if (parsed.transaction) matches = matches.filter((row) => row.transaction_type === parsed.transaction);
  if (parsed.availability) matches = matches.filter((row) => row.availability === parsed.availability);
  if (parsed.numbers.minPrice !== undefined || parsed.numbers.maxPrice !== undefined)
    matches = matches.filter((row) => row.price !== null);
  if (parsed.numbers.minPrice !== undefined) matches = matches.filter((row) => row.price! >= parsed.numbers.minPrice);
  if (parsed.numbers.maxPrice !== undefined) matches = matches.filter((row) => row.price! <= parsed.numbers.maxPrice);
  if (parsed.numbers.minArea !== undefined)
    matches = matches.filter((row) => row.area !== null && row.area >= parsed.numbers.minArea);
  if (parsed.numbers.maxArea !== undefined)
    matches = matches.filter((row) => row.area !== null && row.area <= parsed.numbers.maxArea);
  if (parsed.numbers.bedrooms !== undefined)
    matches = matches.filter((row) => row.bedrooms !== null && row.bedrooms >= parsed.numbers.bedrooms);
  // A listing that does not mention the detail is left out rather than guessed.
  if (parsed.numbers.bathrooms !== undefined)
    matches = matches.filter((row) => (listingDetails(row).bathrooms ?? -1) >= parsed.numbers.bathrooms);
  if (parsed.directions.length)
    matches = matches.filter((row) =>
      (listingDetails(row).direction?.split(', ') || []).some((value) => parsed.directions.includes(value as never)),
    );
  if (parsed.legal.length) matches = matches.filter((row) => parsed.legal.includes(listingDetails(row).legal as never));
  if (parsed.furniture.length)
    matches = matches.filter((row) => parsed.furniture.includes(listingDetails(row).furniture as never));
  return matches;
}

export async function searchRows(parsed: ReturnType<typeof import('./search-params.js').parseSearch>) {
  const rows = await getCatalog();
  return filterRows(rows, parsed).sort((a, b) => compareItems(a, b, parsed.sort, parsed.q));
}

export { areaName, knownProjects };
