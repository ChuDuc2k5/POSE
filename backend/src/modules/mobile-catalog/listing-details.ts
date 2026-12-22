import { hasWholeWord, listingText, splitGeneratedSentence } from './text.js';

export type ListingDetails = {
  bathrooms: number | null;
  direction: string | null;
  floor: number | null;
  floors: number | null;
  legal: string | null;
  furniture: string | null;
};

export type Amenity = { key: string; label: string };

const directions = ['Đông Bắc', 'Đông Nam', 'Tây Bắc', 'Tây Nam', 'Bắc', 'Đông', 'Nam', 'Tây'] as const;
const directionLookup = new Map(directions.map((value) => [listingText(value), value]));

function uniqueOrNull<T>(values: T[]) {
  const unique = [...new Set(values)];
  return unique.length === 1 ? unique[0] : null;
}

function numberValue(value: string) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= 50 ? number : null;
}

function numberWord(value: string) {
  const values: Record<string, number> = {
    một: 1,
    hai: 2,
    ba: 3,
    bốn: 4,
    tư: 4,
    năm: 5,
    sáu: 6,
    bảy: 7,
    tám: 8,
    chín: 9,
    mười: 10,
  };
  return values[value] || null;
}

function readBathrooms(text: string) {
  if (/(?:lầu|tầng)\s*\d{1,2}\s*:\s*\d{1,2}\s*(?:wc|toilet|phòng\s*tắm|vệ\s*sinh|vs)\b/iu.test(text)) return null;
  const values: number[] = [];
  const add = (value: string) => {
    const number = numberValue(value);
    if (number !== null) values.push(number);
  };

  let match: RegExpExecArray | null;
  const compact =
    /(?:^|[^\p{L}\p{N}_])(\d{1,2})\s*(?:pn|p\s*ngủ|n)\s*[,;+]?\s*(\d{1,2})\s*(?:wc|vs)(?=$|[^\p{L}\p{N}_])/giu;
  while ((match = compact.exec(text))) add(match[2]);

  const direct =
    /(?:^|[^\p{L}\p{N}_])(\d{1,2})\s*(?:wc|toilet|phòng\s*tắm|(?:nhà\s+)?vệ\s*sinh|vs)(?=$|[^\p{L}\p{N}_])/giu;
  while ((match = direct.exec(text))) add(match[1]);
  return uniqueOrNull(values);
}

function readDirectionGroups(text: string) {
  const groups: string[][] = [];
  const direction = '(đông bắc|đông nam|tây bắc|tây nam|bắc|đông|nam|tây)';
  const pattern = new RegExp(
    `(?:hướng\\s*:?\\s*(?:(?:nhà|cửa|cửa chính)\\s*:?\\s*)?|cửa chính\\s*hướng\\s*:?\\s*)${direction}(?:(?:\\s*(?:&|và|,|-)\\s*)${direction})*`,
    'giu',
  );
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const after = text.slice(pattern.lastIndex);
    if (/^\s+(?:sài\s+gòn|dân\s+cư|thành\s+phố)(?=$|[^\p{L}\p{N}_])/iu.test(after)) continue;
    const values: string[] = [];
    const found = match[0].match(/đông bắc|đông nam|tây bắc|tây nam|bắc|đông|nam|tây/giu) || [];
    for (const value of found) {
      const canonical = directionLookup.get(listingText(value));
      if (canonical) values.push(canonical);
    }
    if (values.length) groups.push(values);
  }
  return groups;
}

function readDirections(seller: string, generated: string) {
  const own = readDirectionGroups(seller);
  const houseGroups = own.filter((group) => {
    const index = seller.indexOf(group[0].toLocaleLowerCase('vi-VN'));
    return !/ban công\s+hướng\s*$/iu.test(seller.slice(Math.max(0, index - 20), index));
  });
  const groups = houseGroups.length ? houseGroups : own.length ? own : [];
  const fallback = groups.length ? groups : readDirectionGroups(generated);
  if (!fallback.length) return null;
  const values = fallback.flat();
  const unique = [...new Set(values)];
  if (groups.length > 1 && unique.length > 1) return null;
  return unique.join(', ');
}

function isBuilding(propertyType: string | undefined) {
  return /^(house|villa|shop|office)$/iu.test(propertyType || '');
}

function readFloors(text: string, propertyType: string | undefined) {
  if (!isBuilding(propertyType)) return null;
  if (/(?:\d{1,2}\s*(?:-|đến|tới)\s*\d{1,2})\s*tầng/iu.test(text)) return null;
  const values: number[] = [];
  const add = (value: number) => {
    if (Number.isInteger(value) && value >= 1 && value <= 50) values.push(value);
  };
  let match: RegExpExecArray | null;

  const split =
    /(?:^|[^\p{L}\p{N}_])(?:(\d{1,2})|(một|hai|ba|bốn|tư|năm|sáu|bảy|tám|chín|mười))\s*trệt\s*(?:,|\+|và)?\s*(?:(\d{1,2})|(một|hai|ba|bốn|tư|năm|sáu|bảy|tám|chín|mười))\s*(?:lầu|tầng)(?=$|[^\p{L}\p{N}_])/giu;
  while ((match = split.exec(text)))
    add(
      (numberValue(match[1] || '') || numberWord(match[2]) || 0) +
        (numberValue(match[3] || '') || numberWord(match[4]) || 0),
    );

  const onePart =
    /(?:^|[^\p{L}\p{N}_])(?:(\d{1,2})|(một|hai|ba|bốn|tư|năm|sáu|bảy|tám|chín|mười))\s*lầu(?=$|[^\p{L}\p{N}_])/giu;
  while ((match = onePart.exec(text))) add((numberValue(match[1] || '') || numberWord(match[2]) || 0) + 1);

  const structure = /(?:kết cấu|cấu trúc)\s*(\d{1,2})\s*tầng(?=$|[^\p{L}\p{N}_])/giu;
  while ((match = structure.exec(text))) add(Number(match[1]));

  const count = /(?:^|[^\p{L}\p{N}_])(\d{1,2})\s*tầng(?=$|[^\p{L}\p{N}_])/giu;
  while ((match = count.exec(text))) {
    const rest = text.slice(count.lastIndex);
    if (!/^\s*:\s*mái\b/iu.test(rest)) add(Number(match[1]));
  }

  if (/(?:^|[^\p{L}\p{N}_])cấp\s*4(?=$|[^\p{L}\p{N}_])/iu.test(text)) add(1);
  return uniqueOrNull(values);
}

function readFloor(text: string, propertyType: string | undefined) {
  if (!/^(apartment|office)$/iu.test(propertyType || '')) return null;
  if (/tầng\s*:?\s*\d{1,2}\s*(?:-|\/|,|đến|tới)\s*\d{1,2}/iu.test(text)) return null;
  const values: number[] = [];
  const pattern = /(?:^|[^\p{L}\p{N}_])tầng\s*:?\s*(\d{1,2})(?=$|[^\p{L}\p{N}_])/giu;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const rest = text.slice(pattern.lastIndex);
    if (!/^\s*(?:-|đến|tới)\s*\d/iu.test(rest)) values.push(Number(match[1]));
  }
  return uniqueOrNull(values.filter((value) => value >= 1 && value <= 50));
}

function readLegal(text: string) {
  if (/(?:chưa\s+có|không\s+có)\s+sổ/iu.test(text)) return null;
  const values: string[] = [];
  if (hasWholeWord(text, 'sổ hồng riêng')) values.push('Sổ hồng riêng');
  else if (hasWholeWord(text, 'sổ hồng')) values.push('Sổ hồng');
  if (hasWholeWord(text, 'sổ đỏ')) values.push('Sổ đỏ');
  if (/hợp\s+đồng\s+mua\s+bán/iu.test(text)) values.push('Hợp đồng mua bán');
  if (hasWholeWord(text, 'sổ chung')) values.push('Sổ chung');
  return uniqueOrNull(values);
}

function readFurniture(text: string) {
  const values: string[] = [];
  if (/(?:đầy\s+đủ\s+nội\s+thất|full\s+(?:đủ\s+)?nội\s+thất|full\s+nt)/iu.test(text)) values.push('Đầy đủ nội thất');
  if (/(?:nội\s+thất\s+cơ\s+bản|ntcb)/iu.test(text)) values.push('Nội thất cơ bản');
  if (/(?:không\s+(?:có\s+)?nội\s+thất|chưa\s+có\s+nội\s+thất)/iu.test(text)) values.push('Không nội thất');
  return uniqueOrNull(values);
}

const amenities: Array<[string, string, RegExp]> = [
  ['pool', 'Hồ bơi', /hồ\s+bơi/iu],
  ['gym', 'Phòng gym', /(?:phòng\s+gym|gym)/iu],
  ['park', 'Công viên', /công\s+viên/iu],
  ['school', 'Trường học', /trường\s+học/iu],
  ['market', 'Siêu thị/Chợ', /(?:siêu\s+thị|chợ)/iu],
  ['security', 'An ninh', /an\s+ninh/iu],
  ['parking', 'Chỗ để xe', /(?:chỗ\s+đậu\s+xe|chỗ\s+để\s+xe|gara|bãi\s+đỗ\s+xe)/iu],
  ['bbq', 'BBQ', /bbq/iu],
  ['elevator', 'Thang máy', /thang\s+máy/iu],
  ['balcony', 'Ban công', /ban\s+công/iu],
];

function positiveMention(text: string, pattern: RegExp) {
  const expression = new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`);
  let match: RegExpExecArray | null;
  while ((match = expression.exec(text))) {
    const before = text.slice(Math.max(0, match.index - 24), match.index);
    if (!/(?:không\s+có|chưa\s+có|không|chưa)\s*$/iu.test(before)) return true;
  }
  return false;
}

export function extractAmenities(input: string): Amenity[] {
  const text = listingText(input.slice(0, 10_000));
  return amenities.filter(([, , pattern]) => positiveMention(text, pattern)).map(([key, label]) => ({ key, label }));
}

export function parseListingDetails(
  name: string,
  description: string,
  propertyType?: string,
): ListingDetails & { amenities: Amenity[] } {
  const { seller, generated } = splitGeneratedSentence(name, description);
  const bathroomText = /(?:wc|toilet|phòng\s+tắm|vệ\s+sinh|\d{1,2}\s*(?:pn|p\s*ngủ|n)\s*\d{1,2}\s*vs)/iu.test(seller)
    ? seller
    : generated;
  const text = listingText(`${name}\n${description.slice(0, 10_000)}`);
  return {
    bathrooms: readBathrooms(bathroomText),
    direction: readDirections(seller, generated),
    floor: readFloor(text, propertyType),
    floors: readFloors(seller, propertyType),
    legal: readLegal(text),
    furniture: readFurniture(text),
    amenities: extractAmenities(text),
  };
}
