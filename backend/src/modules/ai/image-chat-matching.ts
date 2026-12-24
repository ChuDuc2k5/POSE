import { evidenceReason, isValidListingPrice, type Evidence } from './guard.js';
import { inferSearch } from './infer-search.js';
import { areaAliases } from './location-aliases.js';
import { retrieve } from './ai.service.js';
import type { ImageListing } from './image-chat.logic.js';

const cityOnly = /^(?:tp\.?\s*|thành phố\s*)?(?:hcm|hồ chí minh|ho chi minh|sài gòn|saigon|hà nội|ha noi|hanoi)$/iu;

function canonicalAreaPart(value: string) {
  const part = value.trim();
  const shorthand = part.match(/^p\.\s*(.+)$/iu);
  if (shorthand) return `Phường ${shorthand[1].trim()}`;
  const district = part.match(/^q\.?\s*(\d{1,2})$/iu);
  if (district) return `Quận ${district[1]}`;
  return part;
}

function fallbackLocation(value: string) {
  const parts = value
    .split(',')
    .map((part) => canonicalAreaPart(part))
    .filter(Boolean);
  const explicit = parts.find((part) => /^(?:Phường|Xã|Đặc khu|Thị trấn)(?=\s)/iu.test(part));
  if (explicit) return explicit;
  return parts.find((part) => !cityOnly.test(part) && areaAliases(part).length) || null;
}

export function filtersFor(item: ImageListing) {
  const inferred = item.location ? inferSearch(`bất động sản ${item.location}`) || {} : {};
  const transaction_type = item.transaction_type || (item.price_vnd && item.price_vnd >= 1e9 ? 'Sale' : undefined);
  const inferredLocation = inferred.location
    ? { location: inferred.location }
    : inferred.locations
      ? { locations: inferred.locations }
      : item.location && fallbackLocation(item.location)
        ? { location: fallbackLocation(item.location)! }
        : {};
  return {
    ...(transaction_type ? { transaction_type } : {}),
    ...(item.property_type ? { type: item.property_type } : {}),
    ...(item.price_vnd
      ? { minPrice: Math.round(item.price_vnd * 0.8), maxPrice: Math.round(item.price_vnd * 1.2) }
      : {}),
    ...(item.area_m2 ? { minArea: Math.round(item.area_m2 * 0.75), maxArea: Math.round(item.area_m2 * 1.25) } : {}),
    ...(item.bedrooms !== null ? { bedrooms: item.bedrooms } : {}),
    ...inferredLocation,
    ...(inferredLocation.location ? { location_aliases: areaAliases(inferredLocation.location) } : {}),
    _locationRecognised: Boolean(inferredLocation.location || inferredLocation.locations || !item.location),
  };
}
export type SimilarResult = { related: Evidence[]; unavailable: boolean; insufficient: boolean };
export async function similar(items: ImageListing[], matched: Evidence[]): Promise<SimilarResult> {
  const excluded = matched.map((entry) => entry.id);
  const results = await Promise.all(
    items.map(async (item) => {
      const raw = filtersFor(item),
        { _locationRecognised, ...filters } = raw;
      const hasLocation =
        'location' in filters ? Boolean(filters.location) : 'locations' in filters && Boolean(filters.locations);
      if (!_locationRecognised || !(filters.transaction_type || filters.minPrice) || !(hasLocation || filters.type))
        return { rows: [] as Evidence[], unavailable: false, insufficient: true };
      try {
        let rows = await retrieve({ ...filters, exclude_ids: excluded }, null);
        if (!rows.length) {
          const { bedrooms: _b, minArea: _min, maxArea: _max, ...wide } = filters;
          rows = await retrieve({ ...wide, exclude_ids: excluded }, null);
        }
        return {
          rows: rows.filter(
            (entry) => entry.availability === 'Available' && isValidListingPrice(entry) && !evidenceReason(entry),
          ),
          unavailable: false,
          insufficient: false,
        };
      } catch {
        return { rows: [] as Evidence[], unavailable: true, insufficient: false };
      }
    }),
  );
  const related: Evidence[] = [];
  for (let index = 0; related.length < 3; index++) {
    let added = false;
    for (const result of results) {
      const row = result.rows[index];
      if (row && !related.some((entry) => entry.id === row.id)) {
        related.push(row);
        added = true;
        if (related.length === 3) break;
      }
    }
    if (!added) break;
  }
  return {
    related,
    unavailable: results.some((result) => result.unavailable),
    insufficient: results.every((result) => result.insufficient),
  };
}
