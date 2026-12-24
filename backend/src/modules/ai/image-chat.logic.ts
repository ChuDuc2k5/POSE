import { injection, redactListingCodesSafe, availabilityLabel } from './guard.js';
import { stripPhones } from './privacy.js';
import { priceLabel } from './money.js';
import { shortListingName } from './display.js';
import type { Evidence } from './guard.js';

export const areaLabel = (area: number) => `${String(area).replace('.', ',')} m²`;

export type ImageListing = {
  image: number;
  is_property: boolean;
  readable: boolean;
  code: string | null;
  title: string | null;
  transaction_type: 'Sale' | 'Rent' | null;
  property_type: 'Apartment' | 'House' | 'Land' | 'Villa' | 'Office' | 'Shop' | null;
  price_vnd: number | null;
  area_m2: number | null;
  bedrooms: number | null;
  location: string | null;
  legal: string | null;
  images?: number[];
};
export type ImageMode = 'auto' | 'separate' | 'same';
const textFields = ['code', 'title', 'location', 'legal'] as const;
const cleanText = (value: unknown, max: number) => {
  if (typeof value !== 'string') return null;
  const text = [...stripPhones(value)]
    .filter((char) => (char.codePointAt(0) || 0) > 0x1f && char !== '\u007f')
    .join('')
    .replace(/\s+/gu, ' ')
    .trim();
  return !text || injection(text) ? null : text.slice(0, max) || null;
};
const finite = (value: unknown, max: number, integer = false) =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value > 0 &&
  value <= max &&
  (!integer || Number.isInteger(value))
    ? value
    : null;

export function cleanImageListings(raw: unknown, count: number): ImageListing[] {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { listings?: unknown }).listings))
    throw new Error('INVALID_MODEL_JSON');
  const rows = (raw as { listings: unknown[] }).listings;
  if (rows.length !== count) throw new Error('INVALID_MODEL_JSON');
  return rows.map((entry, index) => {
    if (!entry || typeof entry !== 'object') throw new Error('INVALID_MODEL_JSON');
    const row = entry as Record<string, unknown>;
    if (row.image !== index + 1 || typeof row.is_property !== 'boolean' || typeof row.readable !== 'boolean')
      throw new Error('INVALID_MODEL_JSON');
    const item: ImageListing = {
      image: index + 1,
      is_property: row.is_property,
      readable: row.readable,
      code: cleanText(row.code, 120),
      title: cleanText(row.title, 240),
      transaction_type:
        row.transaction_type === 'Sale' || row.transaction_type === 'Rent' ? row.transaction_type : null,
      property_type: ['Apartment', 'House', 'Land', 'Villa', 'Office', 'Shop'].includes(String(row.property_type))
        ? (row.property_type as ImageListing['property_type'])
        : null,
      price_vnd: finite(row.price_vnd, 1e15),
      area_m2: finite(row.area_m2, 1e6),
      bedrooms: finite(row.bedrooms, 100, true),
      location: cleanText(row.location, 300),
      legal: cleanText(row.legal, 240),
    };
    if (!item.is_property || !item.readable) {
      for (const field of textFields) item[field] = null;
      item.transaction_type = null;
      item.property_type = null;
      item.price_vnd = null;
      item.area_m2 = null;
      item.bedrooms = null;
    }
    return item;
  });
}

export function chooseRelation(items: ImageListing[], mode: ImageMode, modelRelation: 'same' | 'different' | 'unsure') {
  const usable = items.filter((item) => item.is_property && item.readable);
  if (usable.length < 2) return 'same' as const;
  if (mode === 'same') return 'same' as const;
  if (mode === 'separate') return 'different' as const;
  const codes = usable.map((item) => item.code).filter(Boolean) as string[];
  if (new Set(codes.map((code) => code.toLowerCase())).size > 1) return 'different' as const;
  return modelRelation;
}
export function mergeImages(items: ImageListing[]) {
  const merged: ImageListing = { ...items[0], images: items.map((item) => item.image) },
    disagreements: string[] = [];
  for (const field of [
    'code',
    'title',
    'transaction_type',
    'property_type',
    'price_vnd',
    'area_m2',
    'bedrooms',
    'location',
    'legal',
  ] as const) {
    const values = items.map((item) => item[field]).filter((value) => value !== null);
    if (values.length) merged[field] = values[0] as never;
    if (['price_vnd', 'area_m2', 'bedrooms'].includes(field) && new Set(values).size > 1)
      disagreements.push(field === 'price_vnd' ? 'giá' : field === 'area_m2' ? 'diện tích' : 'số phòng ngủ');
  }
  return { item: merged, disagreements };
}
export function imageEvidence(item: ImageListing, number: number, catalogue?: Evidence): Evidence {
  if (catalogue) return { ...catalogue, name: shortListingName(catalogue.name), number, source_type: 'Property' };
  return {
    id: '',
    code: item.code || '',
    name: shortListingName(item.title || 'Căn nhà theo ảnh'),
    price: item.price_vnd,
    availability: 'Available',
    updated_at: '',
    location: item.location || '',
    property_type: item.property_type || '',
    area: item.area_m2,
    bedrooms: item.bedrooms,
    transaction_type: item.transaction_type || undefined,
    price_period: item.transaction_type === 'Rent' ? 'Month' : 'Total',
    number,
    source_type: 'Property',
  };
}
export function comparisonColumns(items: ImageListing[], evidence: Evidence[]) {
  return items.map((item, index) => {
    const catalogue = evidence[index].id ? evidence[index] : null;
    const price = catalogue ? catalogue.price : item.price_vnd;
    const area = catalogue ? (catalogue.area ?? null) : item.area_m2;
    const transaction = catalogue ? (catalogue.transaction_type ?? null) : item.transaction_type;
    return {
      number: item.image,
      images: item.images || [item.image],
      origin: catalogue ? 'terava' : 'image',
      property_id: catalogue?.id || null,
      title: catalogue ? catalogue.name : item.title,
      price,
      transaction_type: transaction,
      area,
      price_per_m2: transaction === 'Sale' && price && area ? Math.round(price / area) : null,
      bedrooms: catalogue ? (catalogue.bedrooms ?? null) : item.bedrooms,
      location: catalogue ? catalogue.location : item.location,
      legal: catalogue ? null : item.legal,
      property_type: catalogue ? catalogue.property_type : item.property_type,
    };
  });
}
type Column = ReturnType<typeof comparisonColumns>[number];
export function highlights(columns: Column[]) {
  const result: { kind: string; number: number }[] = [],
    uniqueWinner = (values: number[], descending: boolean) => {
      const winning = descending ? Math.max(...values) : Math.min(...values);
      return values.filter((value) => value === winning).length === 1 ? winning : null;
    },
    known = <T>(values: (T | null | undefined)[]) =>
      values.filter((value): value is T => value !== null && value !== undefined);
  const types = known(columns.map((column) => column.transaction_type)),
    prices = columns.filter((column) => column.price !== null && column.transaction_type !== null);
  if (types.length === columns.length && new Set(types).size === 1 && prices.length > 1) {
    const value = uniqueWinner(
      prices.map((column) => column.price!),
      false,
    );
    if (value !== null)
      result.push({ kind: 'lowest_price', number: prices.find((column) => column.price === value)!.number });
  }
  const areas = columns.filter((column) => column.area !== null);
  if (areas.length > 1) {
    const value = uniqueWinner(
      areas.map((column) => column.area!),
      true,
    );
    if (value !== null)
      result.push({ kind: 'largest_area', number: areas.find((column) => column.area === value)!.number });
  }
  const knownTypes = known(columns.map((column) => column.transaction_type));
  const perM2 =
    knownTypes.length === columns.length && new Set(knownTypes).size === 1 && knownTypes[0] === 'Sale'
      ? columns.filter((column) => column.price_per_m2 !== null)
      : [];
  if (perM2.length > 1) {
    const value = uniqueWinner(
      perM2.map((column) => column.price_per_m2!),
      false,
    );
    if (value !== null)
      result.push({
        kind: 'lowest_price_per_m2',
        number: perM2.find((column) => column.price_per_m2 === value)!.number,
      });
  }
  const bedrooms = columns.filter((column) => column.bedrooms !== null);
  if (bedrooms.length > 1) {
    const value = uniqueWinner(
      bedrooms.map((column) => column.bedrooms!),
      true,
    );
    if (value !== null)
      result.push({ kind: 'most_bedrooms', number: bedrooms.find((column) => column.bedrooms === value)!.number });
  }
  return result;
}
export function imageReply(
  items: ImageListing[],
  evidence: Evidence[],
  disagreements: string[],
  _related: Evidence[],
  status: string,
  columns = comparisonColumns(items, evidence),
  comparison = highlights(columns),
  suggestions = 'none',
  badImages: string[] = [],
) {
  if (status === 'not_property')
    return 'Mình chưa thấy nội dung bất động sản trong ảnh. Bạn thử gửi ảnh tin đăng hoặc gõ mô tả căn nhà giúp mình nhé.';
  if (status === 'unreadable')
    return 'Mình chưa đọc rõ thông tin trong ảnh. Bạn thử gửi ảnh rõ hơn hoặc gõ mô tả căn nhà giúp mình nhé.';
  const lines = columns.map((column) => {
    const index = items.findIndex((item) => item.image === column.number);
    const facts = [
      column.title,
      column.price !== null ? priceLabel(column.price, column.transaction_type === 'Rent') : null,
      column.area !== null ? areaLabel(column.area) : null,
      column.bedrooms !== null ? `${column.bedrooms} phòng ngủ` : null,
      column.location,
    ]
      .filter(Boolean)
      .join(', ');
    const missing = ['giá', 'diện tích', 'số phòng ngủ', 'khu vực'].filter(
      (label, i) => [column.price, column.area, column.bedrooms, column.location][i] == null,
    );
    const source =
      column.origin === 'terava'
        ? `đang có trên TERAVA (${availabilityLabel(evidence[index].availability, column.transaction_type || undefined)})`
        : 'theo ảnh bạn gửi, mình chưa xác minh được';
    return `Căn số ${column.number}: ${facts || 'mình chưa thấy dữ kiện nào'} ${source}.${missing.length ? ` Chưa thấy ${missing.join(', ')}.${facts ? '' : ' Bạn gõ giúp mình nội dung tin đăng để mình tìm chính xác hơn nhé.'}` : ''}`;
  });
  if (disagreements.length)
    lines.push(`Các ảnh có vẻ khác nhau ở ${disagreements.join(', ')}; mình giữ giá trị đầu tiên theo thứ tự ảnh.`);
  const labels: Record<string, string> = {
    lowest_price: 'có giá thấp nhất',
    largest_area: 'rộng nhất',
    lowest_price_per_m2: 'có giá mỗi m² thấp nhất',
    most_bedrooms: 'có nhiều phòng ngủ nhất',
  };
  if (columns.length > 1 && comparison.length)
    lines.push(`So sánh: ${comparison.map((item) => `căn số ${item.number} ${labels[item.kind]}`).join('; ')}.`);
  if (suggestions === 'area_unknown')
    lines.push('Mình chưa nhận ra khu vực trong ảnh; bạn cho mình biết phường hoặc quận nhé.');
  if (suggestions === 'some')
    lines.push(`Mình gợi ý thêm ${_related.length} căn trên TERAVA gần với tiêu chí này để bạn tham khảo.`);
  if (suggestions === 'empty') lines.push('Mình chưa tìm thấy gợi ý TERAVA phù hợp với tiêu chí đọc được từ ảnh.');
  if (suggestions === 'insufficient')
    lines.push('Mình chưa đủ thông tin để tìm gợi ý; bạn cho mình biết khu vực và ngân sách nhé.');
  if (suggestions === 'unavailable') lines.push('Hiện mình chưa thể lấy gợi ý TERAVA, bạn thử lại sau nhé.');
  if (badImages.length) lines.push(...badImages);
  return redactListingCodesSafe(lines.join('\n'), evidence).slice(0, 8000);
}
