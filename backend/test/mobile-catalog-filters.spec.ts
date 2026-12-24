import { filterRows } from '../src/modules/mobile-catalog/catalog-query.js';
import type { IndexedRow } from '../src/modules/mobile-catalog/catalog-index.js';
import { parseSearch } from '../src/modules/mobile-catalog/search-params.js';

const row = (id: string, description: string) =>
  ({ id, name: 'Nhà phố', location: 'Quận 7', description, property_type: 'House' }) as IndexedRow;
const rows = [
  row('a', 'Nhà 3PN 2WC, hướng Đông Nam, sổ hồng riêng, full nội thất.'),
  row('b', 'Nhà 4PN 4WC, hướng Đông, sổ đỏ, nội thất cơ bản.'),
  row('c', 'Nhà đẹp, vị trí trung tâm, giao thông thuận tiện.'),
];
const find = (query: string) => {
  const parsed = parseSearch(new URLSearchParams(query));
  expect(parsed.fields).toEqual({});
  return filterRows(rows, parsed).map((value) => value.id);
};

describe('mobile catalogue detail filters', () => {
  it('finds listings by bathrooms, direction, legal papers and furniture', () => {
    expect(find('bathrooms=2')).toEqual(['a', 'b']);
    expect(find('bathrooms=3')).toEqual(['b']);
    expect(find('directions=East')).toEqual(['b']);
    expect(find('directions=East,SouthEast')).toEqual(['a', 'b']);
    expect(find('legal=PinkBook')).toEqual(['a']);
    expect(find('legal=RedBook,PinkBook')).toEqual(['a', 'b']);
    expect(find('furniture=Basic')).toEqual(['b']);
    expect(find('bathrooms=2&directions=SouthEast&legal=PinkBook&furniture=Full')).toEqual(['a']);
    expect(find('')).toEqual(['a', 'b', 'c']);
  });

  it('refuses unknown values', () => {
    for (const [key, value] of [
      ['directions', 'Up'],
      ['directions', ''],
      ['legal', 'PinkBook,Bad'],
      ['furniture', 'toString'],
      ['bathrooms', '1.5'],
    ])
      expect(parseSearch(new URLSearchParams({ [key]: value })).fields).toHaveProperty(key);
  });
});
