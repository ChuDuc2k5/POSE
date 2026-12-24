import type { ImageListing } from '../src/modules/ai/image-chat.logic.js';

type Case = [message: string, reply: string | null];
type Group = {
  name: string;
  homes: Partial<ImageListing>[];
  /** Text of the stored photo answer; default: one "Căn số N" line for each readable home. */
  photoReply?: string;
  /** Messages stored after the photo turn. */
  later?: { role: string; content: string; sources?: unknown[] }[];
  cases: Case[];
};
const NOTE = '\nĐây là thông tin theo ảnh bạn gửi, mình chưa xác minh được.';
const noted = (messages: string[], reply: string): Case[] => messages.map((message) => [message, reply + NOTE]);
const plain = (messages: string[], reply: string): Case[] => messages.map((message) => [message, reply]);
const none = (messages: string[]): Case[] => messages.map((message) => [message, null]);

const A = 'Căn số 1: Căn A, 5,2 tỷ đồng, 70 m², 1 phòng ngủ, Quận 7, sổ hồng.';
const B = 'Căn số 2: Căn B, 4,8 tỷ đồng, 60 m², 2 phòng ngủ, Quận 7, chưa rõ pháp lý.';
const COMPARE =
  'So sánh: căn số 2 có giá thấp nhất; căn số 1 rộng nhất; căn số 1 có giá mỗi m² thấp nhất; căn số 2 có nhiều phòng ngủ nhất.';
const CHOOSE =
  'Căn số 1: rộng nhất, giá mỗi m² thấp nhất.\nCăn số 2: giá thấp nhất, nhiều phòng ngủ nhất.\nMình chỉ so được theo thông tin trong ảnh; bạn nên xem nhà và kiểm tra pháp lý trước khi quyết định.';
const UNKNOWN = 'Trong ảnh mình chưa thấy thông tin này. Thông tin mình đọc được:\n';
const CHEAPER = 'Căn số 2 rẻ hơn: 4,8 tỷ đồng, so với căn số 1 là 5,2 tỷ đồng (chênh 400 triệu đồng).';
const DIFFERENCE = 'Hai căn chênh nhau 400 triệu đồng: căn số 1 là 5,2 tỷ đồng, căn số 2 là 4,8 tỷ đồng.';
const PER_M2 = 'Tính theo m², căn số 1 rẻ hơn: khoảng 74,3 triệu đồng/m², so với căn số 2 khoảng 80 triệu đồng/m².';
const WHICH = 'Đây là các căn khác nhau hay cùng một căn?';
const rent = (price_vnd: number): Partial<ImageListing> => ({ transaction_type: 'Rent', price_vnd });

export const followUpGroups: Group[] = [
  {
    name: 'two homes for sale',
    homes: [{}, {}],
    cases: [
      ...noted(
        [
          'Căn nào giá mỗi m² rẻ hơn?',
          'căn nào rẻ hơn tính theo m2',
          'giá trên mét vuông căn nào thấp hơn',
          'can nao gia moi m2 re hon',
          'giá mỗi m2 của 2 căn',
          'gia moi m2 cua 2 can',
          'giá/m2 từng căn',
        ],
        PER_M2,
      ),
      ...noted(
        [
          'Căn nào rẻ hơn',
          'can nao re hon',
          '2 căn này căn nào rẻ hơn?',
          '2 can nay can nao re hon',
          'vậy căn nào rẻ hơn vậy bạn',
          'thế căn nào tiết kiệm hơn',
          'căn nào giá thấp hơn',
          'căn nào giá tốt hơn',
          'căn rẻ nhất là căn nào',
          'căn 1 rẻ hơn căn 2 bao nhiêu',
          'căn nào giá mềm hơn',
        ],
        CHEAPER,
      ),
      ...noted(
        ['Căn nào đắt hơn', 'căn nào mắc hơn', 'căn nào giá cao hơn'],
        'Căn số 1 đắt hơn: 5,2 tỷ đồng, so với căn số 2 là 4,8 tỷ đồng (chênh 400 triệu đồng).',
      ),
      ...noted(
        ['Căn nào lớn hơn', 'căn nào rộng hơn', 'căn nào to hơn', 'căn nào diện tích lớn hơn'],
        'Căn số 1 rộng hơn: 70 m², so với căn số 2 là 60 m².',
      ),
      ...noted(['căn nào nhỏ hơn'], 'Căn số 2 nhỏ hơn: 60 m², so với căn số 1 là 70 m².'),
      ...noted(
        ['Căn nào nhiều phòng ngủ hơn', 'căn nào nhiều phòng hơn'],
        'Căn số 2 nhiều phòng ngủ hơn: 2 phòng ngủ, so với căn số 1 là 1 phòng ngủ.',
      ),
      ...noted(
        [
          'Chênh nhau bao nhiêu tiền?',
          'chênh nhau bao nhiêu',
          'chênh lệch bao nhiêu',
          'hai căn hơn kém nhau bao nhiêu',
          'giá 2 căn chênh nhau bao nhiêu',
          'khác nhau bao nhiêu tiền',
        ],
        DIFFERENCE,
      ),
      ...noted(['diện tích chênh nhau bao nhiêu'], 'Hai căn chênh nhau 10 m²: căn số 1 là 70 m², căn số 2 là 60 m².'),
      ...noted(['căn 2 pháp lý sao', 'căn thứ hai pháp lý sao', 'căn kia pháp lý sao'], 'Căn số 2: chưa rõ pháp lý.'),
      ...noted(['căn nào có sổ hồng'], 'Căn số 1: sổ hồng.\nCăn số 2: chưa rõ pháp lý.'),
      ...noted(['căn số 1 bán hay cho thuê'], 'Căn số 1: đang bán.'),
      ...noted(['giá bao nhiêu', 'căn này giá bao nhiêu'], 'Căn số 1: 5,2 tỷ đồng.\nCăn số 2: 4,8 tỷ đồng.'),
      ...noted(['giá căn 2 là bao nhiêu', 'ảnh số 2 giá bao nhiêu', 'ảnh 2 giá bao nhiêu'], 'Căn số 2: 4,8 tỷ đồng.'),
      ...noted(['căn cuối cùng bao nhiêu m2'], 'Căn số 2: 60 m².'),
      ...noted(['căn đầu bao nhiêu tiền'], 'Căn số 1: 5,2 tỷ đồng.'),
      ...noted(['Căn số 1 có thang máy không?'], UNKNOWN + A),
      ...noted(['căn nào gần trung tâm hơn', 'Căn trong ảnh có thang máy không?'], `${UNKNOWN}${A}\n${B}`),
      ...noted(
        ['cả hai căn đều ở quận 7 hả', 'căn nào ở quận 7', 'hai căn này ở đâu'],
        'Căn số 1: Quận 7.\nCăn số 2: Quận 7.',
      ),
      ...noted(
        ['so sánh lại giúp mình', 'tóm tắt lại 2 căn', 'so sánh 2 căn trên', '2 căn khác nhau thế nào', 'so sánh lại'],
        `${A}\n${B}\n${COMPARE}`,
      ),
      ...plain(
        [
          'Nên mua căn nào?',
          'theo bạn nên chọn căn nào',
          'nên lấy căn 1 hay căn 2',
          'căn nào ngon hơn',
          'căn nào đầu tư tốt hơn',
          'căn nào đáng mua hơn',
          'căn nào hợp cho gia đình 4 người',
        ],
        CHOOSE,
      ),
      ...plain(['Giá này có đắt không'], 'Bạn muốn hỏi căn số mấy? Bạn nhắn "căn số 1" hoặc "căn số 2" giúp mình nhé.'),
      ...none([
        'Giá căn hộ Quận 7 bao nhiêu tiền',
        'giá đất Thủ Đức bao nhiêu tiền một m2',
        'khu vực nào nên đầu tư',
        'gia đình mình 4 người nên ở căn hộ mấy phòng ngủ',
        'pháp lý sổ hồng là gì',
        'có sổ hồng thì cần kiểm tra gì',
        'TERAVA ở đâu',
        'so sánh Quận 7 và Quận 2',
        'Căn hộ 2 phòng ngủ dưới 5 tỷ',
        'căn RV-ABCD12 giá bao nhiêu',
        'lưu căn số 1 giúp mình',
        'nhà phố và chung cư nên mua loại nào',
        'có nên mua nhà lúc này không',
        'phí quản lý chung cư bao nhiêu tiền',
        'giá nhà có giảm không',
        'bao nhiêu tiền thì mua được nhà',
        'mình muốn mua căn hộ cho thuê lại',
        'anh cần căn hộ rộng hơn',
        'có căn nào rẻ hơn không',
        'co can nao re hon khong',
        'còn căn nào rẻ hơn không',
        'bên bạn có căn nào rẻ hơn không',
        'căn số 3 giá bao nhiêu',
        'Đặt lịch xem căn số 1',
        'Vay mua căn số 1 trả góp bao nhiêu',
        'cảm ơn',
        'chào bạn',
        'anh ơi căn hộ quận 7 bao nhiêu',
        'anh tư vấn giúp em',
        'căn nào ở Quận 7 dưới 5 tỷ',
        'tìm căn tương tự căn số 1',
        'gợi ý căn giống căn số 1',
        'căn khác rẻ hơn',
        'mình có 5 tỷ',
        'ok',
        'gọi cho mình về căn 1',
        'mua căn 1 cần thủ tục gì',
        'thị trường tình hình thế nào',
        'hình thức thanh toán ra sao',
        'giá vàng bao nhiêu',
        'so sánh mua nhà và thuê nhà',
        'căn hộ với nhà phố khác nhau thế nào',
        'sổ hồng và sổ đỏ khác nhau thế nào',
        'mình cần thuê căn hộ 2 phòng ngủ',
        'so sánh chung cư và nhà phố',
        'theo anh nên mua khu nào',
        'anh này tư vấn giúp mình giá thuê',
        'em chào anh 2, giá thuê sao anh',
        'hinh nhu ban nham',
        'hình như bạn nhầm',
        'có ảnh thật không',
        'gửi ảnh cho mình xem',
        'cách gửi ảnh',
        'mình muốn gửi ảnh khác',
      ]),
    ],
  },
  {
    name: 'three homes',
    homes: [{}, {}, {}],
    cases: [
      ...noted(
        ['căn nào rẻ nhất'],
        'Căn số 2 rẻ nhất: 4,8 tỷ đồng. Các căn còn lại: căn số 1 là 5,2 tỷ đồng, căn số 3 là 6 tỷ đồng.',
      ),
      ...noted(
        ['căn nào rộng nhất'],
        'Căn số 3 rộng nhất: 90 m². Các căn còn lại: căn số 1 là 70 m², căn số 2 là 60 m².',
      ),
      ...noted(
        ['căn nào giá mỗi m² rẻ nhất'],
        'Tính theo m², căn số 3 rẻ nhất: khoảng 66,7 triệu đồng/m². Các căn còn lại: căn số 1 khoảng 74,3 triệu đồng/m², căn số 2 khoảng 80 triệu đồng/m².',
      ),
      ...noted(
        ['chênh nhau bao nhiêu'],
        'Căn đắt nhất và căn rẻ nhất chênh nhau 1,2 tỷ đồng: căn số 1 là 5,2 tỷ đồng, căn số 2 là 4,8 tỷ đồng, căn số 3 là 6 tỷ đồng.',
      ),
      ...noted(
        ['diện tích chênh nhau bao nhiêu'],
        'Căn rộng nhất và căn nhỏ nhất chênh nhau 30 m²: căn số 1 là 70 m², căn số 2 là 60 m², căn số 3 là 90 m².',
      ),
      ...plain(
        ['Giá này có đắt không'],
        'Bạn muốn hỏi căn số mấy? Bạn nhắn "căn số 1", "căn số 2" hoặc "căn số 3" giúp mình nhé.',
      ),
      ...noted(['căn 1 và căn 2 căn nào rẻ hơn'], CHEAPER),
      ...noted(['căn thứ ba giá bao nhiêu'], 'Căn số 3: 6 tỷ đồng.'),
    ],
  },
  {
    name: 'three homes, two equal',
    homes: [{}, { price_vnd: 5.2e9 }, {}],
    cases: noted(
      ['căn nào rẻ nhất'],
      'Căn số 1 và căn số 2 rẻ nhất, cùng giá: 5,2 tỷ đồng. Các căn còn lại: căn số 3 là 6 tỷ đồng.',
    ),
  },
  {
    name: 'three homes, home 3 for rent',
    homes: [{}, {}, rent(15e6)],
    cases: noted(
      ['căn nào rẻ nhất'],
      'Căn số 1, căn số 2 là tin bán, căn số 3 là tin cho thuê nên mình không so sánh giá được.',
    ),
  },
  {
    name: 'three homes, missing facts on home 2',
    homes: [{}, { price_vnd: null, area_m2: null }, {}],
    cases: [
      ...noted(
        ['căn nào rẻ nhất'],
        'Căn số 1 rẻ nhất: 5,2 tỷ đồng. Các căn còn lại: căn số 3 là 6 tỷ đồng. Căn số 2 chưa rõ giá nên mình chưa so được.',
      ),
      ...noted(
        ['căn nào rộng nhất'],
        'Căn số 3 rộng nhất: 90 m². Các căn còn lại: căn số 1 là 70 m². Căn số 2 chưa rõ diện tích nên mình chưa so được.',
      ),
    ],
  },
  {
    name: 'two homes, price of home 1 missing',
    homes: [{ price_vnd: null }, {}],
    cases: [
      ...noted(
        ['căn nào rẻ hơn', 'chênh nhau bao nhiêu'],
        'Căn số 1 chưa rõ giá nên mình chưa so được. Căn số 2: 4,8 tỷ đồng.',
      ),
      ...noted(
        ['giá mỗi m2 căn nào rẻ hơn'],
        'Căn số 1 chưa rõ giá nên mình chưa so được. Căn số 2: khoảng 80 triệu đồng/m².',
      ),
    ],
  },
  {
    name: 'photo 2 is blurred',
    homes: [{}, { readable: false }, {}],
    cases: [
      ...noted(
        ['căn nào rẻ hơn'],
        'Căn số 1 rẻ hơn: 5,2 tỷ đồng, so với căn số 3 là 6 tỷ đồng (chênh 800 triệu đồng).',
      ),
      ...noted(['căn số 3 giá bao nhiêu', 'căn thứ hai giá bao nhiêu'], 'Căn số 3: 6 tỷ đồng.'),
      ...noted(['giá bao nhiêu'], 'Căn số 1: 5,2 tỷ đồng.\nCăn số 3: 6 tỷ đồng.'),
      ...plain(['căn số 2 giá bao nhiêu'], 'Ảnh 2 mình chưa đọc được nên chưa có thông tin căn này.'),
    ],
  },
  {
    name: 'photo 1 is blurred, one home left',
    homes: [{ readable: false }, {}],
    cases: [
      ...noted(['giá bao nhiêu', 'căn này giá bao nhiêu', 'căn số 2 giá bao nhiêu'], 'Căn số 2: 4,8 tỷ đồng.'),
      ...none(['căn nào rẻ hơn']),
    ],
  },
  {
    name: 'homes for rent',
    homes: [rent(15e6), rent(12e6)],
    cases: [
      ...noted(
        ['căn nào rẻ hơn'],
        'Căn số 2 rẻ hơn: 12 triệu đồng/tháng, so với căn số 1 là 15 triệu đồng/tháng (chênh 3 triệu đồng/tháng).',
      ),
      ...noted(
        ['căn nào rẻ hơn theo m²'],
        'Tính theo m², căn số 2 rẻ hơn: khoảng 200.000 đồng/m²/tháng, so với căn số 1 khoảng 214.000 đồng/m²/tháng.',
      ),
      ...noted(['căn số 1 giá thuê bao nhiêu'], 'Căn số 1: 15 triệu đồng/tháng.'),
    ],
  },
  {
    name: 'one sale, one rent',
    homes: [{}, rent(15e6)],
    cases: noted(
      ['căn nào rẻ hơn', 'chênh nhau bao nhiêu tiền', 'căn nào giá m2 rẻ hơn'],
      'Căn số 1 là tin bán, căn số 2 là tin cho thuê nên mình không so sánh giá được.',
    ),
  },
  {
    name: 'equal values',
    homes: [{}, { price_vnd: 5.2e9, area_m2: 70 }],
    cases: [
      ...noted(['căn nào rẻ hơn', 'chênh nhau bao nhiêu'], 'Hai căn có giá bằng nhau: 5,2 tỷ đồng.'),
      ...noted(['căn nào giá m2 rẻ hơn'], 'Tính theo m², hai căn có giá bằng nhau: khoảng 74,3 triệu đồng/m².'),
      ...noted(['căn nào rộng hơn'], 'Hai căn có diện tích bằng nhau: 70 m².'),
    ],
  },
  {
    name: 'one home',
    homes: [{}],
    cases: [
      ...noted(['giá mỗi m2 bao nhiêu', 'căn này giá mỗi m² bao nhiêu'], 'Căn số 1: khoảng 74,3 triệu đồng/m².'),
      ...noted(['pháp lý thế nào'], 'Căn số 1: sổ hồng.'),
      ...noted(['căn trong ảnh có ban công không'], UNKNOWN + A),
      ...none(['căn nào rẻ hơn', 'căn số 2 giá bao nhiêu', 'căn thứ hai giá bao nhiêu']),
    ],
  },
  {
    name: 'two photos of the same home',
    homes: [{}, { price_vnd: null }],
    photoReply: 'Căn số 1: x',
    cases: [...noted(['giá bao nhiêu'], 'Căn số 1: 5,2 tỷ đồng.'), ...none(['căn nào rẻ hơn'])],
  },
  {
    name: 'not grouped yet',
    homes: [{}, {}],
    photoReply: WHICH,
    cases: [
      ...noted(['căn nào rẻ hơn'], CHEAPER),
      ...noted(['căn số 2 giá bao nhiêu'], 'Căn số 2: 4,8 tỷ đồng.'),
      ...plain(['căn này giá bao nhiêu', 'giá bao nhiêu'], WHICH),
      ...noted(['Các căn khác nhau'], `${A}\n${B}\n${COMPARE}`),
      ...noted(['Cùng một căn'], A),
    ],
  },
  {
    name: 'grouping chosen earlier',
    homes: [{}, { price_vnd: null }],
    photoReply: WHICH,
    later: [
      { role: 'user', content: 'Cùng một căn' },
      { role: 'assistant', content: A, sources: [] },
    ],
    cases: noted(['giá bao nhiêu'], 'Căn số 1: 5,2 tỷ đồng.'),
  },
  {
    name: 'after a newer answer that showed TERAVA listings',
    homes: [{}, {}],
    later: [
      { role: 'user', content: 'Tìm căn hộ Quận 7' },
      { role: 'assistant', content: 'Mình tìm được 2 căn [1] [2]', sources: [{ id: 'x' }, { id: 'y' }] },
    ],
    cases: [
      ...none([
        'căn nào rẻ hơn',
        'căn số 1 giá bao nhiêu',
        'căn này giá bao nhiêu',
        'so sánh lại giúp mình',
        'giá bao nhiêu',
        'nên mua căn nào',
      ]),
      ...noted(['căn nào trong ảnh rẻ hơn', 'trong 2 căn mình gửi căn nào rẻ hơn'], CHEAPER),
      ...noted(['ảnh 2 giá bao nhiêu'], 'Căn số 2: 4,8 tỷ đồng.'),
    ],
  },
  {
    name: 'after a newer answer that listed nearest homes without sources',
    homes: [{}, {}],
    later: [
      { role: 'user', content: 'Tìm căn hộ quận 7 dưới 5 tỷ' },
      {
        role: 'assistant',
        content: 'Các lựa chọn gần tiêu chí nhất:\n[1] Căn X, giá 5,6 tỷ đồng\n[2] Căn Y, giá 8 tỷ đồng',
        sources: [],
      },
    ],
    cases: [
      ...none(['căn số 1 giá bao nhiêu', 'căn nào rẻ hơn', 'căn này có ảnh thật không']),
      ...noted(['căn nào trong ảnh rẻ hơn'], CHEAPER),
    ],
  },
  {
    name: 'after a newer answer without listings',
    homes: [{}, {}],
    later: [
      { role: 'user', content: 'thủ tục công chứng thế nào' },
      { role: 'assistant', content: 'Bạn cần chuẩn bị giấy tờ…', sources: [] },
    ],
    cases: noted(['căn nào rẻ hơn'], CHEAPER),
  },
];
