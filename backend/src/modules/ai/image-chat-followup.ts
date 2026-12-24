import { marketSummary } from './market.js';
import { areaLabel } from './image-chat.logic.js';
import { comparison, perM2, perM2Label } from './image-chat-followup-compare.js';
import {
  applies,
  compareQuestion,
  currentOrStoredChoice,
  foldText,
  intent,
  selectedHomes,
  type IntentKind,
} from './image-chat-followup-intent.js';
import {
  groupedHomes,
  hasGrouping,
  homeLine,
  latestPhoto,
  comparisonLine,
  chooseReply,
  money,
  type Home,
  type StoredMessage,
} from './image-chat-followup-parse.js';

export type PhotoFollowUp = {
  homes: Home[];
  message: string;
  kind: IntentKind;
  selected: Home[];
  ungrouped: boolean;
  clarify: boolean;
  laterSources: boolean;
};

export function photoFollowUp(message: string, messages: StoredMessage[]): PhotoFollowUp | null {
  const photo = latestPhoto(messages);
  if (!photo) return null;
  const choice = currentOrStoredChoice(message, messages, photo.userIndex);
  const grouped =
    hasGrouping(photo) ||
    choice.currentChoice ||
    messages
      .slice(photo.userIndex + 1)
      .some(
        (item) => item.role === 'user' && /^(?:cac can khac nhau|cung mot can)$/u.test(foldText(item.content || '')),
      );
  const homes = groupedHomes(
    photo,
    choice.same ||
      (!choice.currentChoice &&
        hasGrouping(photo) &&
        new Set((photo.assistant?.content || '').matchAll(/^Căn số (\d+):/gimu)).size === 1),
  );
  const laterSources =
    photo.assistantIndex >= 0 &&
    messages
      .slice(photo.assistantIndex + 1)
      .some(
        (item) =>
          item.role === 'assistant' &&
          ((Array.isArray(item.sources) && item.sources.length > 0) || /\[\d+\]/u.test(item.content || '')),
      );
  if (!applies(message, homes, laterSources, choice.currentChoice)) return null;
  const kind = choice.currentChoice ? 'summary' : intent(message);
  if (compareQuestion(message) && homes.filter((home) => home.readable).length < 2) return null;
  const selected = selectedHomes(message, homes);
  const explicitHome =
    /căn (?:số \d+|\d+|thứ (?:hai|ba)|đầu(?: tiên)?|cuối)/u.test(message) ||
    /can (?:so \d+|\d+|thu (?:hai|ba)|dau(?: tien)?|cuoi)/u.test(foldText(message));
  if (explicitHome && !selected.length) return null;
  const compare = compareQuestion(message);
  return {
    homes,
    message,
    kind,
    selected,
    ungrouped: !grouped,
    clarify: !grouped && !compare && !explicitHome,
    laterSources,
  };
}

function factReply(result: PhotoFollowUp) {
  const homes = result.selected.length ? result.selected : result.homes;
  const readableHomes = homes.filter((home) => home.readable);
  const answerHomes = readableHomes.length ? readableHomes : homes;
  const unreadable = answerHomes.filter((home) => !home.readable);
  if (unreadable.length && result.kind !== 'unknown')
    return unreadable.map((home) => `Ảnh ${home.image} mình chưa đọc được nên chưa có thông tin căn này.`).join('\n');
  if (result.kind === 'unknown')
    return `Trong ảnh mình chưa thấy thông tin này. Thông tin mình đọc được:\n${answerHomes.map(homeLine).join('\n')}`;
  const labels: Record<string, (home: Home) => string> = {
    price: (home) => (home.price_vnd === null ? 'chưa rõ giá' : money(home)),
    area: (home) => (home.area_m2 === null ? 'chưa rõ diện tích' : areaLabel(home.area_m2)),
    bedrooms: (home) => (home.bedrooms === null ? 'chưa rõ phòng ngủ' : `${home.bedrooms} phòng ngủ`),
    location: (home) => home.location || 'chưa rõ khu vực',
    legal: (home) => home.legal || 'chưa rõ pháp lý',
    transaction: (home) =>
      home.transaction_type === 'Rent'
        ? 'đang cho thuê'
        : home.transaction_type === 'Sale'
          ? 'đang bán'
          : 'chưa rõ giao dịch',
  };
  return labels[result.kind]
    ? answerHomes.map((home) => `Căn số ${home.image}: ${labels[result.kind](home)}.`).join('\n')
    : answerHomes.map(homeLine).join('\n');
}

function needsNote(result: PhotoFollowUp) {
  const answered = (result.selected.length ? result.selected : result.homes).filter((home) => home.readable);
  return result.kind !== 'choose' && answered.some((home) => !home.terava);
}

export async function answerPhotoFollowUp(result: PhotoFollowUp): Promise<string> {
  if (result.clarify) return 'Đây là các căn khác nhau hay cùng một căn?';
  const homes = result.selected.length ? result.selected : result.homes;
  let reply: string;
  if (result.kind === 'choose') {
    reply = `${chooseReply(homes)}\nMình chỉ so được theo thông tin trong ảnh; bạn nên xem nhà và kiểm tra pháp lý trước khi quyết định.`;
  } else if (result.kind === 'summary') {
    const line = comparisonLine(homes);
    reply = `${homes.map(homeLine).join('\n')}${line ? `\n${line}` : ''}`;
  } else if (
    [
      'cheapest',
      'expensive',
      'largest_area',
      'smallest_area',
      'most_bedrooms',
      'fewest_bedrooms',
      'per_m2',
      'difference',
    ].includes(result.kind)
  ) {
    reply = comparison(result);
  } else if (result.kind === 'market') {
    if (homes.length > 1 && result.selected.length !== 1) {
      const numbers = homes.map((home) => `"căn số ${home.image}"`);
      const choices = numbers.length > 1 ? `${numbers.slice(0, -1).join(', ')} hoặc ${numbers.at(-1)}` : numbers[0];
      return `Bạn muốn hỏi căn số mấy? Bạn nhắn ${choices} giúp mình nhé.`;
    }
    const home = result.selected.length === 1 ? result.selected[0] : homes[0];
    const own = perM2(home);
    const market =
      own === null
        ? ''
        : await marketSummary(
            {
              location: home.location,
              property_type: home.property_type || undefined,
              transaction_type: home.transaction_type || undefined,
              area: home.area_m2,
            },
            home.transaction_type === 'Rent' ? 'rent' : 'per_m2',
          ).catch(() => '');
    reply =
      `${own === null ? '' : `Căn số ${home.image} có giá khoảng ${perM2Label(own, home.transaction_type === 'Rent')}. `}${market || 'Hiện TERAVA chưa có đủ tin cùng loại trong khu vực để so sánh giá.'}`.trim();
  } else {
    reply = factReply(result);
  }
  if (needsNote(result)) reply += '\nĐây là thông tin theo ảnh bạn gửi, mình chưa xác minh được.';
  return reply;
}
