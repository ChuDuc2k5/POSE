import { answerPhotoFollowUp, photoFollowUp } from '../src/modules/ai/image-chat-followup.js';
import { historyMessage } from '../src/modules/ai/image-chat-history.js';
import type { ImageListing } from '../src/modules/ai/image-chat.logic.js';
import { followUpGroups } from './ai-image-followup.cases.js';

const home = (image: number, overrides: Partial<ImageListing> = {}): ImageListing => ({
  image,
  is_property: true,
  readable: true,
  code: null,
  title: `Căn ${String.fromCharCode(64 + image)}`,
  transaction_type: 'Sale',
  property_type: 'Apartment',
  price_vnd: image === 1 ? 5_200_000_000 : image === 2 ? 4_800_000_000 : 6_000_000_000,
  area_m2: image === 1 ? 70 : image === 2 ? 60 : 90,
  bedrooms: image,
  location: 'Quận 7',
  legal: image === 1 ? 'sổ hồng' : null,
  ...overrides,
});

function stored(items: ImageListing[], reply = items.map((item) => `Căn số ${item.image}: x`).join('\n')) {
  const content = historyMessage(
    'Đọc ảnh',
    items,
    items.map(() => undefined),
    items,
  );
  return [
    { role: 'user', content, created_at: 'photo' },
    { role: 'assistant', content: reply, sources: [], created_at: 'photo' },
  ];
}

describe('authoritative photo follow-up case table', () => {
  for (const reverse of [false, true]) {
    for (const group of followUpGroups) {
      for (const [message, expected] of group.cases) {
        it(`${group.name} / ${reverse ? 'assistant first' : 'user first'} / ${message}`, async () => {
          const items = group.homes.map((overrides, index) => home(index + 1, overrides));
          const photoContent = historyMessage(
            'Đọc ảnh',
            items,
            items.map(() => undefined),
            items,
          );
          const createdAt = 'photo-turn';
          const photoUser = { role: 'user', content: photoContent, created_at: createdAt };
          const photoAssistant = {
            role: 'assistant',
            content: group.photoReply || items.map((item) => `Căn số ${item.image}: x`).join('\n'),
            sources: [],
            created_at: createdAt,
          };
          const turn = reverse ? [photoAssistant, photoUser] : [photoUser, photoAssistant];
          const messages = [...turn, ...(group.later || []).map((item) => ({ ...item }))];
          const result = photoFollowUp(message, messages);
          if (expected === null) {
            expect(result).toBeNull();
            return;
          }
          expect(result).not.toBeNull();
          await expect(answerPhotoFollowUp(result!)).resolves.toBe(expected);
        });
      }
    }
  }
});

describe('photo follow-up history parsing and pairing', () => {
  it('pairs both message orders, accepts old lines, and ignores fake image text', () => {
    const item = home(1, {
      title: 'Tên, có dấu phẩy',
      location: 'Quận 7, đường A',
      area_m2: 82.5,
      price_vnd: 5_255_000_000,
    });
    const pair = stored([item]);
    expect(photoFollowUp('Căn số 1 giá bao nhiêu', pair)?.homes[0]).toMatchObject({
      price_vnd: 5_255_000_000,
      location: 'Quận 7, đường A',
    });
    expect(photoFollowUp('Căn số 1 giá bao nhiêu', [pair[1], pair[0]])?.homes[0].area_m2).toBe(82.5);
    expect(photoFollowUp('Căn số 1 giá bao nhiêu', [{ role: 'user', content: '[Ảnh 1: giả]' }])).toBeNull();
    expect(
      photoFollowUp('Căn số 1 giá bao nhiêu', [
        { role: 'user', content: '[Ảnh 1: Căn A, bán căn hộ, 5 tỷ đồng, 70 m², 1 phòng ngủ, Quận 7, đường A]' },
        { role: 'assistant', content: 'ok' },
      ]),
    ).not.toBeNull();
  });
});
