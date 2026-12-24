import { knownProjects } from './known-projects.js';
import { foldText } from './text.js';

export const propertyTypes = ['Apartment', 'House', 'Land', 'Villa', 'Office', 'Shop'] as const;
export const availabilities = ['Available', 'Reserved', 'Sold', 'Unavailable'] as const;
export const sorts = ['relevance', 'newest', 'priceAsc', 'priceDesc', 'areaAsc', 'areaDesc'] as const;
export const transactions = ['Sale', 'Rent'] as const;

/** Query values and the wording read from a listing, see listing-details.ts. */
export const detailChoices = {
  directions: {
    East: ['Đông'],
    West: ['Tây'],
    South: ['Nam'],
    North: ['Bắc'],
    SouthEast: ['Đông Nam'],
    NorthEast: ['Đông Bắc'],
    SouthWest: ['Tây Nam'],
    NorthWest: ['Tây Bắc'],
  },
  legal: {
    PinkBook: ['Sổ hồng', 'Sổ hồng riêng'],
    RedBook: ['Sổ đỏ'],
    SaleContract: ['Hợp đồng mua bán'],
    SharedBook: ['Sổ chung'],
  },
  furniture: {
    Full: ['Đầy đủ nội thất'],
    Basic: ['Nội thất cơ bản'],
    None: ['Không nội thất'],
  },
} as const satisfies Record<string, Record<string, readonly string[]>>;

/** Turns "Full,Basic" into the wording to look for; null when a value is unknown. */
function chosenWords(choices: Record<string, readonly string[]>, value: string | null) {
  if (value === null) return [];
  const keys = value.split(',').map((key) => key.trim());
  return keys.every((key) => Object.hasOwn(choices, key)) ? keys.flatMap((key) => choices[key]) : null;
}

function repeatedOrUnknown(params: URLSearchParams, allowed: string[]) {
  const fields: Record<string, string> = {};
  for (const key of new Set(params.keys())) {
    if (!allowed.includes(key) || params.getAll(key).length > 1) fields[key] = 'Bộ lọc không hợp lệ.';
  }
  return fields;
}

function validNumber(value: string, max: number, integer: boolean) {
  const number = Number(value);
  return (
    /^\d+(?:\.\d{1,2})?$/u.test(value) &&
    Number.isFinite(number) &&
    number >= 0 &&
    number <= max &&
    (!integer || Number.isInteger(number))
  );
}

export function parseSearch(params: URLSearchParams) {
  const fields = repeatedOrUnknown(params, [
    'q',
    'location',
    'types',
    'project',
    'transaction',
    'minPrice',
    'maxPrice',
    'minArea',
    'maxArea',
    'bedrooms',
    'bathrooms',
    'directions',
    'legal',
    'furniture',
    'availability',
    'sort',
    'page',
    'pageSize',
  ]);
  const get = (key: string) => params.get(key);
  const qRaw = get('q')?.trim() || '';
  const locationRaw = get('location')?.trim() || '';
  if (qRaw && (qRaw.length < 2 || qRaw.length > 120)) fields.q = 'Nhập từ 2 đến 120 ký tự.';
  if (locationRaw.length > 120) fields.location = 'Nhập tối đa 120 ký tự.';

  const typeValue = get('types');
  const types = (typeValue || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (
    typeValue !== null &&
    (!types.length || types.length > 6 || types.some((value) => !propertyTypes.includes(value as never)))
  )
    fields.types = 'Loại bất động sản không hợp lệ.';

  const project = get('project');
  if (project !== null && (!project || !knownProjects.some((value) => value.id === project)))
    fields.project = 'Dự án không hợp lệ.';
  const transaction = get('transaction');
  if (transaction !== null && (!transaction || !transactions.includes(transaction as never)))
    fields.transaction = 'Giao dịch không hợp lệ.';
  const availability = get('availability');
  if (availability !== null && (!availability || !availabilities.includes(availability as never)))
    fields.availability = 'Tình trạng không hợp lệ.';
  const sort = get('sort') || (qRaw ? 'relevance' : 'newest');
  if (get('sort') !== null && (!get('sort') || !sorts.includes(sort as never))) fields.sort = 'Sắp xếp không hợp lệ.';

  const numbers: Record<string, number> = {};
  for (const key of ['minPrice', 'maxPrice', 'minArea', 'maxArea', 'bedrooms', 'bathrooms']) {
    const value = get(key);
    if (value === null) continue;
    const rooms = key === 'bedrooms' || key === 'bathrooms';
    const max = key.includes('Price') ? 1e15 : rooms ? 100 : 1e9;
    if (!value || !validNumber(value, max, rooms)) fields[key] = 'Giá trị không hợp lệ.';
    else numbers[key] = Number(value);
  }
  if (numbers.minPrice !== undefined && numbers.maxPrice !== undefined && numbers.minPrice > numbers.maxPrice)
    fields.maxPrice = 'Giá trị tối đa phải lớn hơn hoặc bằng tối thiểu.';
  if (numbers.minArea !== undefined && numbers.maxArea !== undefined && numbers.minArea > numbers.maxArea)
    fields.maxArea = 'Giá trị tối đa phải lớn hơn hoặc bằng tối thiểu.';

  const directions = chosenWords(detailChoices.directions, get('directions'));
  const legal = chosenWords(detailChoices.legal, get('legal'));
  const furniture = chosenWords(detailChoices.furniture, get('furniture'));
  if (!directions) fields.directions = 'Hướng không hợp lệ.';
  if (!legal) fields.legal = 'Pháp lý không hợp lệ.';
  if (!furniture) fields.furniture = 'Nội thất không hợp lệ.';

  const page = Number(get('page') || 1);
  const pageSize = Number(get('pageSize') || 12);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10_000) fields.page = 'Trang không hợp lệ.';
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 50)
    fields.pageSize = 'Số lượng mỗi trang không hợp lệ.';

  return {
    fields,
    q: foldText(qRaw),
    location: foldText(locationRaw),
    types,
    project,
    transaction,
    availability,
    sort,
    numbers,
    directions: directions || [],
    legal: legal || [],
    furniture: furniture || [],
    page,
    pageSize,
  };
}

export function normalizeQuery(value: string) {
  return foldText(value);
}
