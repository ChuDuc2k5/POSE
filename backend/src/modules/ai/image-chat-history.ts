import { validCriteria } from './criteria-memory.js';
import { filtersFor } from './image-chat-matching.js';
import { priceLabel } from './money.js';
import type { Evidence } from './guard.js';
import { areaLabel, type ImageListing } from './image-chat.logic.js';

export function criteriaFor(item: ImageListing, catalogue?: Evidence) {
  const source = catalogue
    ? {
        ...item,
        transaction_type: catalogue.transaction_type || null,
        property_type: catalogue.property_type as ImageListing['property_type'],
        price_vnd: catalogue.price,
        area_m2: catalogue.area ?? null,
        bedrooms: catalogue.bedrooms ?? null,
        location: catalogue.location || null,
      }
    : item;
  const { _locationRecognised, ...filters } = filtersFor(source);
  const criteria = Object.fromEntries(
    Object.entries(filters).filter(([key, value]) => !key.startsWith('_') && value !== undefined),
  );
  return validCriteria(criteria) ? criteria : {};
}

export function historyMessage(
  message: string,
  items: ImageListing[],
  matchedRows: (Evidence | undefined)[],
  grouped: ImageListing[],
) {
  const lines = items.map((item) => {
    if (!item.is_property || !item.readable) return `[Ảnh ${item.image}: không đọc được]`;
    const match = grouped.findIndex((entry) => entry.images?.includes(item.image) || entry.image === item.image),
      catalogue = matchedRows[match],
      type = catalogue?.transaction_type || item.transaction_type,
      typeLabel: Record<string, string> = {
        Apartment: 'căn hộ',
        House: 'nhà phố',
        Land: 'đất',
        Villa: 'biệt thự',
        Office: 'văn phòng',
        Shop: 'mặt bằng',
      },
      title = catalogue ? catalogue.name.slice(0, 80) : (item.title || 'bất động sản').slice(0, 80),
      location = catalogue ? catalogue.location.slice(0, 120) : (item.location || 'chưa rõ khu vực').slice(0, 120),
      price = catalogue ? catalogue.price : item.price_vnd,
      area = catalogue ? catalogue.area : item.area_m2,
      bedrooms = catalogue ? catalogue.bedrooms : item.bedrooms,
      legal = catalogue
        ? (catalogue.details || 'chưa rõ pháp lý').slice(0, 60)
        : (item.legal || 'chưa rõ pháp lý').slice(0, 60),
      source = catalogue ? ', có trên TERAVA' : '';
    const parts = [
      title,
      `${type === 'Sale' ? 'bán' : type === 'Rent' ? 'cho thuê' : 'chưa rõ giao dịch'} ${typeLabel[catalogue?.property_type || item.property_type || ''] || ''}`.trim(),
      price ? priceLabel(price, type === 'Rent') : 'chưa rõ giá',
      area ? areaLabel(area) : 'chưa rõ diện tích',
      bedrooms !== null && bedrooms !== undefined ? `${bedrooms} phòng ngủ` : 'chưa rõ phòng ngủ',
      location,
      legal,
      source.replace(/^,\s*/u, ''),
    ];
    return `[Ảnh ${item.image}: ${parts.filter(Boolean).join(', ')}]`;
  });
  const lineLimit = Math.max(1, Math.floor((1999 - Math.max(0, lines.length - 1)) / Math.max(1, lines.length)));
  const bounded = lines.map((line) => (line.length <= lineLimit ? line : `${line.slice(0, lineLimit - 1)}]`));
  const room = Math.max(0, 2000 - bounded.reduce((total, line) => total + line.length + 1, 0));
  return `${(message || 'Đọc ảnh bất động sản').slice(0, room)}\n${bounded.join('\n')}`;
}
