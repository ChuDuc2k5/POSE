import { uuidPattern } from '../../common/catalog.js';
import { type WebRequest } from '../../common/http.js';
import { authClient } from '../auth/session.js';
import { catalogError, catalogJson } from '../catalog/catalog.service.js';
import { getCatalog } from './catalog-index.js';
import { parseSearch } from './search-params.js';
import {
  areaName,
  knownProjects,
  compareNewest,
  commonArea,
  item,
  queryMatches,
  relevance,
  searchRows,
} from './catalog-query.js';
import { parseListingDetails } from './listing-details.js';
import { foldText } from './text.js';

function invalid(fields: Record<string, string>) {
  return catalogError('INVALID_FILTER', 'Kiểm tra bộ lọc tìm kiếm.', 400, fields);
}

function projectSummary(rows: Awaited<ReturnType<typeof getCatalog>>, projectId: string) {
  const matches = rows.filter((row) => row.knownProject?.id === projectId);
  const project = knownProjects.find((value) => value.id === projectId)!;
  const cover = [...matches].filter((row) => row.cover_id).sort(compareNewest)[0];
  return {
    id: project.id,
    name: project.name,
    area: commonArea(matches),
    total: matches.length,
    cover_id: cover?.cover_id || null,
  };
}

export async function home() {
  try {
    const rows = await getCatalog();
    const newest = [...rows].sort(compareNewest);
    const types = (['Apartment', 'House', 'Land', 'Villa', 'Office', 'Shop'] as const)
      .map((type) => {
        const matches = rows.filter((row) => row.property_type === type);
        const cover = [...matches].filter((row) => row.cover_id).sort(compareNewest)[0];
        return { type, total: matches.length, cover_id: cover?.cover_id || null };
      })
      .filter((value) => value.total > 0)
      .sort((a, b) => b.total - a.total || a.type.localeCompare(b.type));
    const projects = knownProjects
      .map((project) => projectSummary(rows, project.id))
      .filter((value) => value.total > 0)
      .sort((a, b) => b.total - a.total || a.id.localeCompare(b.id))
      .slice(0, 8);
    const latest = newest.slice(0, 8);
    return catalogJson({
      total: rows.length,
      types,
      projects,
      latest: latest.map((row) => item(row)),
      rent: newest
        .filter((row) => row.transaction_type === 'Rent' && !latest.includes(row))
        .slice(0, 8)
        .map((row) => item(row)),
    });
  } catch {
    return catalogError('CATALOG_UNAVAILABLE', 'Chưa thể tải danh mục bất động sản.', 503);
  }
}

export async function suggest(request: WebRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const fields: Record<string, string> = {};
    for (const key of new Set(params.keys()))
      if (!['q', 'transaction'].includes(key) || params.getAll(key).length > 1) fields[key] = 'Bộ lọc không hợp lệ.';
    const raw = params.get('q')?.trim() || '';
    if (!params.has('q') || raw.length < 2 || raw.length > 120) fields.q = 'Nhập từ 2 đến 120 ký tự.';
    const transaction = params.get('transaction');
    if (transaction !== null && !['Sale', 'Rent'].includes(transaction)) fields.transaction = 'Giao dịch không hợp lệ.';
    if (Object.keys(fields).length) return invalid(fields);

    const query = foldText(raw);
    const allRows = await getCatalog();
    const rows = transaction ? allRows.filter((row) => row.transaction_type === transaction) : allRows;
    const projects = knownProjects
      .filter((project) => projectMatchesQuery(project, raw))
      .map((project) => {
        const matches = rows.filter((row) => row.knownProject?.id === project.id);
        return { id: project.id, name: project.name, area: commonArea(matches), total: matches.length };
      })
      .filter((project) => project.total > 0)
      .sort((a, b) => b.total - a.total || a.id.localeCompare(b.id))
      .slice(0, 5);

    const areas = new Map<string, { name: string; total: number }>();
    for (const row of allRows) {
      const name = areaName(row.location);
      if (!name || !queryMatches({ ...row, normalized: row.normalizedLocation }, raw)) continue;
      const entry = areas.get(name) || { name, total: 0 };
      entry.total++;
      areas.set(name, entry);
    }
    const areasOutput = [...areas.values()]
      .map((entry) => ({
        ...entry,
        total: allRows.filter(
          (row) => areaName(row.location) === entry.name && (!transaction || row.transaction_type === transaction),
        ).length,
      }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
      .slice(0, 5);

    const properties = rows
      .filter((row) => queryMatches(row, raw))
      .sort((a, b) => relevance(b, query) - relevance(a, query) || compareNewest(a, b))
      .slice(0, 5)
      .map((row) => ({
        id: row.id,
        name: row.name,
        location: row.location,
        price: row.price,
        price_period: row.price_period,
        transaction_type: row.transaction_type,
        currency: row.currency,
        cover_id: row.cover_id,
      }));
    return catalogJson({ projects, areas: areasOutput, properties });
  } catch {
    return catalogError('CATALOG_UNAVAILABLE', 'Chưa thể gợi ý bất động sản.', 503);
  }
}

function projectMatchesQuery(project: (typeof knownProjects)[number], query: string) {
  const folded = foldText(query);
  return [project.name, ...project.aliases].some((value) => foldText(value).includes(folded));
}

export async function search(request: WebRequest) {
  try {
    const parsed = parseSearch(request.nextUrl.searchParams);
    if (Object.keys(parsed.fields).length) return invalid(parsed.fields);
    const rows = await searchRows(parsed);
    const start = (parsed.page - 1) * parsed.pageSize;
    return catalogJson({
      items: rows.slice(start, start + parsed.pageSize).map((row) => item(row)),
      total: rows.length,
      page: parsed.page,
      pageSize: parsed.pageSize,
    });
  } catch {
    return catalogError('CATALOG_UNAVAILABLE', 'Chưa thể tìm kiếm bất động sản.', 503);
  }
}

export async function detail(_request: WebRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!uuidPattern.test(id)) return catalogError('NOT_FOUND', 'Không tìm thấy sản phẩm.', 404);
    const rows = await getCatalog();
    const row = rows.find((value) => value.id === id);
    if (!row) return catalogError('NOT_FOUND', 'Sản phẩm không tồn tại hoặc không còn được công bố.', 404);
    const mediaResult = await authClient()
      .from('property_media')
      .select('id,name,media_type,sort_order')
      .eq('property_id', id)
      .eq('visibility', 'Public')
      .eq('visible', true)
      .eq('removed', false)
      .order('sort_order')
      .order('id');
    if (mediaResult.error) throw mediaResult.error;
    const media = (mediaResult.data || []) as Array<{
      id: string;
      name: string;
      media_type: string;
      sort_order: number;
    }>;
    const details = item(row, true);
    const parsed = parseListingDetails(row.name, row.description, row.property_type);
    return catalogJson({
      item: details,
      details: {
        bathrooms: parsed.bathrooms,
        direction: parsed.direction,
        floor: parsed.floor,
        floors: parsed.floors,
        legal: parsed.legal,
        furniture: parsed.furniture,
      },
      amenities: parsed.amenities,
      project: row.knownProject
        ? {
            id: row.knownProject.id,
            name: row.knownProject.name,
            area: commonArea(rows.filter((value) => value.knownProject?.id === row.knownProject?.id)),
          }
        : null,
      media: media
        .filter((value) => value.media_type === 'Image')
        .map(({ id: mediaId, name, sort_order }) => ({ id: mediaId, name, sort_order })),
      documents: media
        .filter((value) => value.media_type === 'Document')
        .map(({ id: mediaId, name }) => ({ id: mediaId, name })),
    });
  } catch {
    return catalogError('CATALOG_UNAVAILABLE', 'Chưa thể tải chi tiết sản phẩm.', 503);
  }
}
