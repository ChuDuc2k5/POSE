import { wordsMatch } from '../src/modules/mobile-catalog/catalog-query.js';
import { describe, expect, it } from 'vitest';
import { identifyProject } from '../src/modules/mobile-catalog/known-projects.js';
import { parseListingDetails } from '../src/modules/mobile-catalog/listing-details.js';
import { parseSearch } from '../src/modules/mobile-catalog/search-params.js';

describe('mobile catalogue listing parser', () => {
  const bathroomCases: Array<[string, number | null]> = [
    ['2WC', 2],
    ['2 WC', 2],
    ['3wc', 3],
    ['10 WC', 10],
    ['2 toilet', 2],
    ['2 phòng tắm', 2],
    ['3 vệ sinh', 3],
    ['3 nhà vệ sinh', 3],
    ['2N1VS', 1],
    ['2PN2wc', 2],
    ['5pn,5wc', 5],
    ['2p ngủ 1wc', 1],
    ['Phòng tắm rộng, 1 WC', 1],
    ['1PN1WC, ban công Đông', 1],
    ['Lầu 1: 1WC, lầu 2: 1WC', null],
    ['Có 2 WC và 3 phòng tắm', null],
    ['Dịch vụ vệ sinh, thu gom rác', null],
    ['2 máy vệ sinh', null],
    ['Không có WC', null],
    ['Sảnh chung sạch sẽ', null],
  ];

  it.each(bathroomCases)('reads bathroom fact from %s', (text, expected) => {
    expect(parseListingDetails('Căn hộ', text, 'Apartment').bathrooms).toBe(expected);
  });

  const directionCases: Array<[string, string | null]> = [
    ['Hướng Bắc', 'Bắc'],
    ['Hướng Đông', 'Đông'],
    ['Hướng Nam', 'Nam'],
    ['Hướng Tây', 'Tây'],
    ['Hướng Đông Bắc', 'Đông Bắc'],
    ['Hướng Đông Nam', 'Đông Nam'],
    ['Hướng Tây Bắc', 'Tây Bắc'],
    ['Hướng Tây Nam', 'Tây Nam'],
    ['Hướng: Nam & Đông Nam', 'Nam, Đông Nam'],
    ['Hướng nhà: Đông, cửa chính hướng Đông', 'Đông'],
    ['Ban công hướng Nam', 'Nam'],
    ['Hướng Nam và Hướng Nam', 'Nam'],
    ['Hướng Nam. Hướng Bắc', null],
    ['Hướng Tây Sài Gòn', null],
    ['Phía Đông thành phố', null],
    ['Đông dân cư', null],
  ];

  it.each(directionCases)('reads direction fact from %s', (text, expected) => {
    expect(parseListingDetails('Nhà phố', text, 'House').direction).toBe(expected);
  });

  const floorCases: Array<[string, number | null, string]> = [
    ['1 trệt, 2 lầu', 3, 'House'],
    ['1 trệt + 3 lầu', 4, 'House'],
    ['trệt 2 lầu', 3, 'House'],
    ['một trệt hai lầu', 3, 'House'],
    ['Kết cấu 3 tầng', 3, 'House'],
    ['5 tầng', 5, 'House'],
    ['5Tầng', 5, 'House'],
    ['cấp 4', 1, 'House'],
    ['1 tầng. Hướng Đông', 1, 'House'],
    ['tầng 7: mái', null, 'House'],
    ['2-3 tầng', null, 'House'],
    ['Nhà một trệt hai lầu, sân thượng', 3, 'House'],
    ['tầng 10', 10, 'Apartment'],
    ['tầng: 12', 12, 'Office'],
    ['Mã căn tầng 21', 21, 'Apartment'],
    ['tầng 10 và tầng 11', null, 'Apartment'],
    ['tầng 10', null, 'Land'],
    ['1 trệt 2 lầu', null, 'Apartment'],
  ];

  it.each(floorCases)('reads floor structure from %s', (text, expected, type) => {
    const result = parseListingDetails('Bất động sản', text, type);
    expect(type === 'Apartment' || type === 'Office' ? result.floor : result.floors).toBe(expected);
  });

  const legalCases: Array<[string, string | null]> = [
    ['Sổ hồng riêng', 'Sổ hồng riêng'],
    ['Sổ hồng', 'Sổ hồng'],
    ['Sổ đỏ', 'Sổ đỏ'],
    ['Hợp đồng mua bán', 'Hợp đồng mua bán'],
    ['Sổ chung', 'Sổ chung'],
    ['chưa có sổ hồng', null],
    ['không có sổ', null],
    ['Sổ hồng riêng và Sổ đỏ', null],
  ];

  it.each(legalCases)('reads legal status from %s', (text, expected) => {
    expect(parseListingDetails('Nhà', text, 'House').legal).toBe(expected);
  });

  const furnitureCases: Array<[string, string | null]> = [
    ['Đầy đủ nội thất', 'Đầy đủ nội thất'],
    ['Full nội thất', 'Đầy đủ nội thất'],
    ['full nt', 'Đầy đủ nội thất'],
    ['Nội thất cơ bản', 'Nội thất cơ bản'],
    ['ntcb', 'Nội thất cơ bản'],
    ['Không nội thất', 'Không nội thất'],
    ['Chưa có nội thất', 'Không nội thất'],
    ['Căn hộ có nội thất đẹp', null],
    ['Nội thất và ban công', null],
  ];

  it.each(furnitureCases)('reads furniture status from %s', (text, expected) => {
    expect(parseListingDetails('Căn hộ', text, 'Apartment').furniture).toBe(expected);
  });

  it('returns array amenities and ignores negations', () => {
    const result = parseListingDetails(
      'Căn hộ',
      'Có hồ bơi, phòng gym, công viên, trường học, siêu thị, an ninh, chỗ để xe, BBQ, thang máy, ban công. Không có chợ.',
      'Apartment',
    );
    expect(result.amenities).toEqual([
      { key: 'pool', label: 'Hồ bơi' },
      { key: 'gym', label: 'Phòng gym' },
      { key: 'park', label: 'Công viên' },
      { key: 'school', label: 'Trường học' },
      { key: 'market', label: 'Siêu thị/Chợ' },
      { key: 'security', label: 'An ninh' },
      { key: 'parking', label: 'Chỗ để xe' },
      { key: 'bbq', label: 'BBQ' },
      { key: 'elevator', label: 'Thang máy' },
      { key: 'balcony', label: 'Ban công' },
    ]);
  });

  it('does not use the generated sentence for floors and lets seller text win', () => {
    const result = parseListingDetails(
      'Nhà phố 1 trệt 3 lầu',
      'Hướng Bắc. Tiện ích: 2 phòng tắm. 1 tầng. Hướng Nam. Nguồn: dữ liệu Revoland',
      'House',
    );
    expect(result.floors).toBe(4);
    expect(result.bathrooms).toBe(2);
    expect(result.direction).toBe('Bắc');
  });

  it('recognises the generated sentence without its amenities part', () => {
    const result = parseListingDetails(
      'Nhà phố bán gấp',
      'Giá thương lượng. 5 phòng tắm. 1 tầng. Hướng Tây Bắc. Nguồn: dữ liệu Revoland.',
      'House',
    );
    expect(result).toMatchObject({ floors: null, bathrooms: 5, direction: 'Tây Bắc' });
    expect(parseListingDetails('Nhà', 'Bán gấp. 1 tầng. Nguồn: dữ liệu Revoland', 'House').floors).toBeNull();
  });

  it('matches unfinished words and keeps numbered areas together', () => {
    expect(wordsMatch('can ho vinhomes grand park', 'vinho')).toBe(true);
    expect(wordsMatch('can ho quan 1', 'can ho q1')).toBe(true);
    expect(wordsMatch('can ho quan 10', 'can ho quan 1')).toBe(false);
    expect(wordsMatch('can ho 1 phong ngu quan 7', 'can ho quan 1')).toBe(false);
    expect(wordsMatch('phuong 12, quan 3', 'phuong 1')).toBe(false);
  });

  it('caps parser input at ten thousand description characters', () => {
    expect(parseListingDetails('Nhà', `${'x'.repeat(10_000)} Hướng Bắc`, 'House').direction).toBeNull();
  });
});

describe('mobile catalogue project and query rules', () => {
  it('matches name/location projects and only explicit description mentions', () => {
    expect(identifyProject('Căn hộ Vinhomes Grand Park', '', '')?.id).toBe('vinhomes-grand-park');
    expect(identifyProject('Căn hộ The Origami', '', '')?.id).toBe('vinhomes-grand-park');
    expect(identifyProject('Căn hộ', 'Gần Vinhomes Grand Park', '')).toBeNull();
    expect(identifyProject('Căn hộ', 'Cạnh Vinhomes Central Park', '')).toBeNull();
    expect(identifyProject('Căn hộ', '', 'Vị trí đẹp Vinhomes Grand Park giá tốt')).toBeNull();
    expect(identifyProject('Căn hộ', '', 'Căn hộ tại Vinhomes Grand Park')).not.toBeNull();
  });

  it('rejects unknown, repeated, and invalid search parameters', () => {
    expect(parseSearch(new URLSearchParams('unknown=1')).fields.unknown).toBeTruthy();
    expect(parseSearch(new URLSearchParams('types=Apartment&types=House')).fields.types).toBeTruthy();
    expect(parseSearch(new URLSearchParams('types=Apartment,Nope')).fields.types).toBeTruthy();
    expect(parseSearch(new URLSearchParams('pageSize=51')).fields.pageSize).toBeTruthy();
    expect(parseSearch(new URLSearchParams('q=a')).fields.q).toBeTruthy();
    expect(parseSearch(new URLSearchParams('q=')).fields).toEqual({});
  });
});
