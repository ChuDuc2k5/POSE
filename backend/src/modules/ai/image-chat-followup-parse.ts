import {
  areaLabel,
  comparisonColumns,
  highlights,
  imageEvidence,
  mergeImages,
  type ImageListing,
} from './image-chat.logic.js';
import { priceLabel } from './money.js';

export type StoredMessage = {
  role?: string;
  content?: string;
  sources?: unknown;
  created_at?: string | null;
};
export type Home = ImageListing & { terava: boolean };
export type PhotoTurn = {
  homes: Home[];
  assistant?: StoredMessage;
  assistantIndex: number;
  userIndex: number;
};

const types: Record<string, ImageListing['property_type']> = {
  'căn hộ': 'Apartment',
  'nhà phố': 'House',
  đất: 'Land',
  'biệt thự': 'Villa',
  'văn phòng': 'Office',
  'mặt bằng': 'Shop',
};
const isUnknown = (value: string) => value.startsWith('chưa rõ');

function parsePrice(raw: string) {
  if (isUnknown(raw)) return null;
  let match = raw.match(/^([\d.,]+) tỷ đồng$/u);
  if (match) return Number(match[1].replace(',', '.')) * 1e9;
  match = raw.match(/^(\d+) tỷ (\d+) triệu đồng$/u);
  if (match) return Number(match[1]) * 1e9 + Number(match[2]) * 1e6;
  match = raw.match(/^([\d.,]+) triệu đồng(?:\/tháng)?$/u);
  if (match) return Number(match[1].replace(',', '.')) * 1e6;
  match = raw.match(/^([\d.]+) đồng(?:\/tháng)?$/u);
  return match ? Number(match[1].replace(/\./gu, '')) : null;
}

function parseNumber(raw: string) {
  if (isUnknown(raw)) return null;
  const value = Number(raw.replace(/ m²| phòng ngủ/gu, '').replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

export function parsePhotoLine(line: string): Home | null {
  const outer = line.match(/^\[Ảnh (\d+): (.*)\]$/u);
  if (!outer) return null;
  if (outer[2] === 'không đọc được') {
    return {
      image: Number(outer[1]),
      is_property: true,
      readable: false,
      code: null,
      title: null,
      transaction_type: null,
      property_type: null,
      price_vnd: null,
      area_m2: null,
      bedrooms: null,
      location: null,
      legal: null,
      terava: false,
    };
  }
  const fields = outer[2].match(
    /^(.*), ((?:bán|cho thuê|chưa rõ giao dịch)(?: (?:căn hộ|nhà phố|đất|biệt thự|văn phòng|mặt bằng))?), (chưa rõ giá|[\d.,]+ tỷ(?: \d+ triệu)? đồng|[\d.,]+ triệu đồng(?:\/tháng)?|[\d.]+ đồng(?:\/tháng)?), (chưa rõ diện tích|[\d.,]+ m²), (chưa rõ phòng ngủ|\d+ phòng ngủ), (.*)$/u,
  );
  if (!fields) return null;
  const [, title, transactionText, priceText, areaText, bedroomText, tail] = fields;
  const terava = tail.endsWith(', có trên TERAVA');
  const withoutSource = tail.replace(/, có trên TERAVA$/u, '');
  const legalIndex = withoutSource.indexOf(', pháp lý:');
  const oldUnknown = legalIndex < 0 && withoutSource.endsWith(', chưa rõ pháp lý');
  const location = (
    legalIndex < 0
      ? oldUnknown
        ? withoutSource.replace(/, chưa rõ pháp lý$/u, '')
        : withoutSource
      : withoutSource.slice(0, legalIndex)
  ).trim();
  const legalText = legalIndex < 0 ? null : withoutSource.slice(legalIndex + ', pháp lý:'.length).trim();
  return {
    image: Number(outer[1]),
    is_property: true,
    readable: true,
    code: null,
    title: title.trim(),
    transaction_type: transactionText.startsWith('bán')
      ? 'Sale'
      : transactionText.startsWith('cho thuê')
        ? 'Rent'
        : null,
    property_type: Object.entries(types).find(([label]) => transactionText.endsWith(label))?.[1] || null,
    price_vnd: parsePrice(priceText),
    area_m2: parseNumber(areaText),
    bedrooms: parseNumber(bedroomText),
    location: location || null,
    legal: legalText && !isUnknown(legalText) ? legalText : null,
    terava,
  };
}

function parsePhotoLines(content: string) {
  return content
    .split(/\r?\n/u)
    .map((line) => parsePhotoLine(line.trim()))
    .filter((item): item is Home => Boolean(item));
}

function groupingNumbers(content: string) {
  return [...content.matchAll(/^Căn số (\d+):/gimu)].map((match) => Number(match[1]));
}

function assistantFor(messages: StoredMessage[], index: number) {
  if (messages[index].created_at) {
    const exact = messages.findIndex(
      (item) => item.role === 'assistant' && item.created_at === messages[index].created_at,
    );
    if (exact >= 0) return exact;
  }
  return [index - 1, index + 1].find((candidate) => messages[candidate]?.role === 'assistant') ?? -1;
}

export function latestPhoto(messages: StoredMessage[]) {
  let result: PhotoTurn | null = null;
  for (const [index, message] of messages.entries()) {
    if (message.role !== 'user' || typeof message.content !== 'string') continue;
    const homes = parsePhotoLines(message.content);
    if (homes.length) {
      const assistantIndex = assistantFor(messages, index);
      result = { homes, assistant: messages[assistantIndex], assistantIndex, userIndex: index };
    }
  }
  return result;
}

export function groupedHomes(photo: PhotoTurn, same: boolean) {
  const numbers = groupingNumbers(photo.assistant?.content || '');
  const unique = [...new Set(numbers.filter((number) => number > 0))];
  const readable = photo.homes.filter((home) => home.readable);
  if (same || unique.length === 1)
    return [
      {
        ...mergeImages(readable).item,
        image: readable[0]?.image ?? photo.homes[0]?.image ?? 1,
        terava: readable.every((home) => home.terava),
      } as Home,
    ];
  return photo.homes.map((home) => ({ ...home }));
}

export function hasGrouping(photo: PhotoTurn) {
  return groupingNumbers(photo.assistant?.content || '').length > 0;
}

export function homeLine(home: Home) {
  const facts = [
    home.title,
    home.price_vnd === null ? null : priceLabel(home.price_vnd, home.transaction_type === 'Rent'),
    home.area_m2 === null ? null : areaLabel(home.area_m2),
    home.bedrooms === null ? null : `${home.bedrooms} phòng ngủ`,
    home.location,
    home.legal || 'chưa rõ pháp lý',
  ];
  return `Căn số ${home.image}: ${facts.filter(Boolean).join(', ')}.`;
}

export function money(home: Home) {
  return priceLabel(home.price_vnd, home.transaction_type === 'Rent');
}

export function comparisonLine(homes: Home[]) {
  const labels: Record<string, string> = {
    lowest_price: 'có giá thấp nhất',
    largest_area: 'rộng nhất',
    lowest_price_per_m2: 'có giá mỗi m² thấp nhất',
    most_bedrooms: 'có nhiều phòng ngủ nhất',
  };
  const columns = comparisonColumns(
    homes,
    homes.map((home, index) => imageEvidence(home, index + 1)),
  );
  const items = highlights(columns);
  return items.length
    ? `So sánh: ${items.map((item) => `căn số ${item.number} ${labels[item.kind]}`).join('; ')}.`
    : '';
}

export function chooseReply(homes: Home[]) {
  const labels: Record<string, string> = {
    lowest_price: 'giá thấp nhất',
    largest_area: 'rộng nhất',
    lowest_price_per_m2: 'giá mỗi m² thấp nhất',
    most_bedrooms: 'nhiều phòng ngủ nhất',
  };
  const columns = comparisonColumns(
    homes,
    homes.map((home, index) => imageEvidence(home, index + 1)),
  );
  const byHome = new Map<number, string[]>();
  highlights(columns).forEach((item) =>
    byHome.set(item.number, [...(byHome.get(item.number) || []), labels[item.kind]]),
  );
  return homes
    .map(
      (home) => `Căn số ${home.image}: ${byHome.get(home.image)?.join(', ') || 'chưa có điểm nổi bật theo số liệu'}.`,
    )
    .join('\n');
}
