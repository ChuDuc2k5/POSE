import { inferSearch } from './infer-search.js';
import { listingCodes } from './history-aware.js';
import type { Home, StoredMessage } from './image-chat-followup-parse.js';

export function foldText(value: string) {
  return value.normalize('NFC').toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gu, 'd');
}

export function currentOrStoredChoice(message: string, messages: StoredMessage[], userIndex: number) {
  const current = foldText(message);
  const choices = ['cac can khac nhau', 'cung mot can'];
  const currentChoice = choices.includes(current);
  const stored = messages
    .slice(userIndex + 1)
    .find((item) => item.role === 'user' && choices.includes(foldText(item.content || '')));
  return { currentChoice, same: current === 'cung mot can' || foldText(stored?.content || '') === 'cung mot can' };
}

export type IntentKind =
  | 'price'
  | 'area'
  | 'bedrooms'
  | 'location'
  | 'legal'
  | 'transaction'
  | 'cheapest'
  | 'expensive'
  | 'largest_area'
  | 'smallest_area'
  | 'most_bedrooms'
  | 'fewest_bedrooms'
  | 'per_m2'
  | 'difference'
  | 'choose'
  | 'summary'
  | 'market'
  | 'unknown';

export function intent(text: string): IntentKind {
  const value = foldText(text);
  if (
    /(?:moi|tren|mot|theo) m2|(?:gia|tinh).*m2|(?:moi|tren|mot|theo).*m²|(?:moi|tren).*met vuong|\/m(?:2|²)/u.test(
      value,
    )
  )
    return 'per_m2';
  if (/nen mua|nen chon|chon can|ngon hon|dang tien|nen lay|lay can|dau tu tot|dang mua|hop cho/u.test(value))
    return 'choose';
  if (/so sanh|tom tat|cac can khac nhau|2 can khac nhau|khac nhau.*the nao|cung mot can/u.test(value))
    return 'summary';
  if (/dat khong|gia nay.*(?:on|hop ly)|gia tot khong/u.test(value)) return 'market';
  if (/chenh nhau|chenh lech|hon kem|khac nhau.*bao nhieu/u.test(value)) return 'difference';
  if (/re nhat|thap nhat|re hon|thap gia|gia thap|tiet kiem|gia tot|gia mem/u.test(value)) return 'cheapest';
  if (/dat nhat|cao nhat|dat hon|mac hon|gia cao/u.test(value)) return 'expensive';
  if (
    /(?:dien tich.*)?(?:^|[^\p{L}])(?:lon|rong|to)(?: hon| nhat)?(?=$|[^\p{L}])|(?:^|[^\p{L}])rong (?:nhat|hon)(?=$|[^\p{L}])/u.test(
      value,
    )
  )
    return 'largest_area';
  if (/dien tich.*nho|nho nhat|nho hon/u.test(value)) return 'smallest_area';
  if (/nhieu phong/u.test(value)) return 'most_bedrooms';
  if (/it phong/u.test(value)) return 'fewest_bedrooms';
  if (/phap ly|so hong|so do|co so/u.test(value)) return 'legal';
  if (/dien tich|bao nhieu m2|bao nhieu m²/u.test(value)) return 'area';
  if (/phong ngu|may phong/u.test(value)) return 'bedrooms';
  if (/(?:o dau|o (?:quan|q\.?\s*\d)|khu vuc|dia diem)(?!.*(?:gia(?! dinh)|bao nhieu tien))/u.test(value))
    return 'location';
  if (/ban hay cho thue|dang ban|dang cho thue/u.test(value)) return 'transaction';
  return /gia(?! dinh)|bao nhieu tien/u.test(value) ? 'price' : 'unknown';
}

export function selectedHomes(text: string, homes: Home[]) {
  const value = foldText(text);
  const readable = homes.filter((home) => home.readable);
  const numbers = [...value.matchAll(/can(?: so)?\s*(\d+)/gu)].map((match) => Number(match[1]));
  numbers.push(
    ...[...value.matchAll(/(?:^|[^\p{L}])anh(?: so)?\s*(\d+)/gu)].map((match) => Number(match[1] || match[2])),
  );
  if (/cac can|hai can|2 can|ba can|3 can/u.test(value) && !numbers.length) return homes;
  if (/can thu hai/u.test(value) && readable[1]) numbers.push(readable[1].image);
  if (/can dau(?: tien)?/u.test(value) && readable[0]) numbers.push(readable[0].image);
  if (/can thu ba/u.test(value) && readable[2]) numbers.push(readable[2].image);
  if (/can cuoi/u.test(value) && readable.at(-1)) numbers.push(readable.at(-1)!.image);
  if (/can kia/u.test(value) && homes.length === 2) numbers.push(2);
  if (/can (?:nay|do)/u.test(value) && homes.length === 1) numbers.push(homes[0].image);
  if (/(?:can thu hai|can thu ba|can dau tien|can cuoi)/u.test(value) && !numbers.length) return [];
  const valid = [...new Set(numbers)].filter((number) => homes.some((home) => home.image === number));
  return valid.length ? homes.filter((home) => valid.includes(home.image)) : homes;
}

function hasPhotoWord(text: string) {
  const value = foldText(text);
  const marked = text.normalize('NFC').toLocaleLowerCase('vi');
  const wholeMarkedPhotoWord =
    /(?:^|[^\p{L}])ảnh(?=$|[^\p{L}])/u.test(marked) ||
    (/(?:^|[^\p{L}])hình(?=$|[^\p{L}])/u.test(marked) &&
      !/(?:^|[^\p{L}])tình hình(?=$|[^\p{L}])/u.test(marked) &&
      !/(?:^|[^\p{L}])hình thức(?=$|[^\p{L}])/u.test(marked));
  const wholeUnmarkedPhotoWord =
    /(?:^|[^\p{L}])hinh(?=$|[^\p{L}])/u.test(value) &&
    !/(?:^|[^\p{L}])tinh hinh(?=$|[^\p{L}])/u.test(value) &&
    !/(?:^|[^\p{L}])hinh thuc(?=$|[^\p{L}])/u.test(value);
  return wholeMarkedPhotoWord || wholeUnmarkedPhotoWord || /(?:can|tin) (?:minh|toi) gui/u.test(value);
}

function hasPhotoPointer(text: string) {
  const marked = text.normalize('NFC').toLocaleLowerCase('vi');
  const value = foldText(text);
  // "anh" is a pronoun: with Vietnamese marks only "ảnh"/"hình" count, without marks only clear phrases do.
  if (/(?:^|[^\p{L}])(?:can|tin) (?:minh|toi)(?: (?:vua|da))? gui/u.test(value)) return true;
  if (/\p{M}/u.test(marked.normalize('NFD')))
    return /(?:^|[^\p{L}])(?:(?:trong|theo|mấy) (?:ảnh|hình)|(?:ảnh|hình)(?: số)? \d+|(?:ảnh|hình) (?:này|đó|trên)|(?:ảnh|hình) (?:mình|tôi)(?: (?:vừa|đã))? gửi)(?=$|[^\p{L}\d])/u.test(
      marked,
    );
  return /(?:^|[^\p{L}])(?:trong (?:anh|hinh)|hinh(?: so)? \d+|hinh (?:nay|do|tren))(?=$|[^\p{L}\d])/u.test(value);
}

function hasPointer(text: string) {
  return (
    /căn (?:số \d+|\d+|thứ (?:hai|ba)|đầu(?: tiên)?|cuối|này|đó|kia)/u.test(text) ||
    /can (?:so \d+|\d+|thu (?:hai|ba)|dau(?: tien)?|cuoi|nay|do|kia)/u.test(foldText(text))
  );
}

function hasShortForm(text: string) {
  const value = foldText(text)
    .replace(/[?!.,]/gu, '')
    .trim();
  const removable =
    /^(?:gia|gia moi m2|gia tren met vuong|gia theo m2|dien tich|phap ly|phap ly the nao|gia nay co dat khong|so sanh lai giup minh|chenh nhau bao nhieu|chenh nhau bao nhieu tien|chenh lech bao nhieu|dien tich chenh nhau bao nhieu|bao nhieu|the nao|sao|khong|giup minh|lai|moi|tren|mot|theo|m2|tien|co|can)$/u;
  return (
    removable.test(value) ||
    [
      'gia bao nhieu',
      'so sanh lai',
      'khac nhau bao nhieu tien',
      'so sanh 2 can',
      'tom tat lai 2 can',
      'chenh nhau bao nhieu',
      'chenh nhau bao nhieu tien',
      'dien tich chenh nhau bao nhieu',
      'phap ly the nao',
      'so sanh lai giup minh',
      'gia moi m2 bao nhieu',
      'gia nay co dat khong',
    ].includes(value)
  );
}

function excluded(text: string) {
  const value = foldText(text);
  const marked = text.normalize('NFC').toLocaleLowerCase('vi');
  const hasVietnameseMarks = /\p{M}/u.test(text.normalize('NFD'));
  return (
    /so sanh .*mua nha .*thue nha/u.test(value) ||
    /(?:^|[^\p{L}])(?:lưu|yêu thích|đặt cọc|đặt lịch|hẹn|gọi|liên hệ|chuyên viên|vay|trả góp|lãi suất|thuế|thủ tục|công chứng|tìm|kiếm|gợi ý|giống|tương tự)(?=$|[^\p{L}])/u.test(
      marked,
    ) ||
    (!hasVietnameseMarks &&
      /(?:^|[^\p{L}])(?:luu|yeu thich|dat coc|dat lich|hen|goi|lien he|chuyen vien|vay|tra gop|lai suat|thu tuc|cong chung|tim|kiem|goi y|giong|tuong tu)(?=$|[^\p{L}])/u.test(
        value,
      ))
  );
}

export function applies(text: string, homes: Home[], laterSources: boolean, choice: boolean) {
  if (excluded(text)) return false;
  const photoWord = hasPhotoWord(text);
  const photoPointer = hasPhotoPointer(text);
  if (laterSources && !photoPointer) return false;
  const pointer = hasPointer(text);
  const requestedNumbers = [...foldText(text).matchAll(/can(?: so)?\s*(\d+)/gu)].map((match) => Number(match[1]));
  if (requestedNumbers.some((number) => !homes.some((home) => home.image === number))) return false;
  const inferred = inferSearch(text);
  const hasSearchSubject = Boolean(
    inferred && (inferred.location || inferred.locations || inferred.maxPrice || inferred.minPrice),
  );
  const currentKind = intent(text);
  if (photoWord && !photoPointer && currentKind === 'unknown') return false;
  if ((hasSearchSubject || listingCodes(text).length) && !photoWord && !pointer) {
    const onlyLocation =
      hasSearchSubject &&
      currentKind === 'location' &&
      inferred?.maxPrice === undefined &&
      inferred?.minPrice === undefined;
    const unknownPhotoFact = hasSearchSubject && /gan trung tam/u.test(foldText(text));
    if (!onlyLocation && !unknownPhotoFact) return false;
  }
  if (homes.length === 1 && /can nao/u.test(foldText(text)) && !pointer && !photoWord) return false;
  const folded = foldText(text);
  if (/(?:co|con) can nao|ben ban co can nao/u.test(folded)) return false;
  const questionPointer = /(?:^|[^\p{L}\d])(?:can nao|(?:cac|hai|ba|tung|2|3) can)(?=$|[^\p{L}])/u.test(folded);
  return choice || photoPointer || pointer || questionPointer || hasShortForm(text);
}

export function compareQuestion(text: string) {
  return /can nao|so sanh|chenh nhau|hon kem|re hon|dat hon|rong hon|nhieu hon/u.test(foldText(text));
}
