const wordCharacter = String.raw`[\p{L}\p{N}_]`;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Text used when a fact is extracted from a listing. Accents are preserved. */
export function listingText(value: string | null | undefined) {
  return (value || '').normalize('NFKC').normalize('NFC').toLocaleLowerCase('vi-VN').replace(/\s+/gu, ' ').trim();
}

/** Search text: NFC, lower-case, Vietnamese accents folded, and whitespace collapsed. */
export function foldText(value: string | null | undefined) {
  return listingText(value)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/gu, 'd')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function hasWholeWord(text: string, value: string) {
  const token = escapeRegExp(listingText(value));
  if (!token) return false;
  return new RegExp(`(?:^|[^\\p{L}\\p{N}_])${token}(?=$|[^\\p{L}\\p{N}_])`, 'u').test(text);
}

/** Every word of folded search text starts with the folded query word; numbers must be equal. */
export function hasFoldedPrefix(text: string, value: string) {
  if (/^\d+$/u.test(value)) return hasFoldedWord(text, value);
  return new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escapeRegExp(value)}`, 'u').test(text);
}

export function hasFoldedWord(text: string, value: string) {
  const token = escapeRegExp(foldText(value));
  if (!token) return false;
  return new RegExp(`(?:^|[^\\p{L}\\p{N}_])${token}(?=$|[^\\p{L}\\p{N}_])`, 'u').test(text);
}

export function areaName(location: string) {
  return location.split(',')[0]?.trim() || '';
}

export function splitGeneratedSentence(name: string, description: string) {
  const source = listingText(`${name}\n${description.slice(0, 10_000)}`);
  if (!/nguồn:\s*dữ liệu revoland\s*\.?$/u.test(source)) return { seller: source, generated: '' };
  // The importer appends "Tiện ích: … 2 phòng tắm. 1 tầng. Hướng Đông. Nguồn: …"; every part is optional.
  const facts = source.search(
    /(?:\d{1,2} phòng tắm\. )?(?:\d{1,3} tầng\. )?(?:hướng [\p{L} ]{2,12}\. )?(?:có nội thất\. )?nguồn: dữ liệu revoland\s*\.?$/u,
  );
  const amenities = source.lastIndexOf('tiện ích:');
  const marker = amenities >= 0 ? Math.min(amenities, facts) : facts;
  return { seller: source.slice(0, marker).trim(), generated: source.slice(marker) };
}

export { wordCharacter };
