import request from 'supertest';
import { historyMessage } from '../src/modules/ai/image-chat-history.js';
import {
  createAiImageChatFixture,
  row,
  type AiImageChatFixture,
  type FixtureResponse,
} from './ai-image-chat.fixture.js';

const id = '10000000-0000-4000-8000-000000000001';
const token = 'follow-up-http';

function photoHistory(
  items = [row(1, { price_vnd: 5_200_000_000 }), row(2, { price_vnd: 4_800_000_000 })],
  reply = 'Căn số 1: x\nCăn số 2: y',
) {
  return [
    {
      role: 'user',
      content: historyMessage(
        'Đọc ảnh',
        items,
        items.map(() => undefined),
        items,
      ),
      created_at: 'same',
    },
    { role: 'assistant', content: reply, sources: [], created_at: 'same' },
  ];
}

describe('AI image follow-up HTTP', () => {
  let fixture: AiImageChatFixture;

  beforeAll(async () => {
    fixture = await createAiImageChatFixture();
  });
  afterAll(async () => fixture?.close());

  beforeEach(() => {
    fixture.reset();
    fixture.session = () => ({
      status: 200,
      body: {
        id,
        status: 'Open',
        store_transcript: true,
        message_count: 2,
        messages: photoHistory(),
      },
    });
  });

  function chat(message: string, extra: Record<string, unknown> = {}) {
    return request(fixture.app.getHttpServer())
      .post('/api/ai/chat')
      .set('Origin', 'https://web.example')
      .set('Authorization', `Bearer ${token}`)
      .send({ session_id: id, message, store_transcript: true, ...extra });
  }

  it('returns the exact no-model body and exact commit payload', async () => {
    const response = await chat('Căn nào rẻ hơn').expect(200);
    const reply =
      'Căn số 2 rẻ hơn: 4,8 tỷ đồng, so với căn số 1 là 5,2 tỷ đồng (chênh 400 triệu đồng).\nĐây là thông tin theo ảnh bạn gửi, mình chưa xác minh được.';
    expect(response.body).toEqual({
      session: { id },
      reply,
      scope: 'in_scope',
      sources: [],
      related: [],
      criteria: {},
      blocked: false,
      proposals: [],
      pending_actions: [],
    });
    const commits = fixture.requests.filter((entry) => entry.url.includes('pose_system_ai_commit_chat'));
    expect(commits).toHaveLength(1);
    expect(JSON.parse(commits[0].body)).toEqual({
      p_session: id,
      p_user: fixture.userId(token),
      p_hash: null,
      p_store: true,
      p_message: 'Căn nào rẻ hơn',
      p_reply: reply,
      p_sources: [],
      p_actions: [],
      p_fields: {},
      p_score: null,
    });
    expect(fixture.requests.some((entry) => entry.url.includes('/v1/chat/completions'))).toBe(false);
    expect(fixture.requests.some((entry) => entry.url.includes('/property_public_catalog'))).toBe(false);
  });

  it('returns clarify metadata when the stored photo turn has no grouping', async () => {
    fixture.session = () => ({
      status: 200,
      body: { id, status: 'Open', store_transcript: true, messages: photoHistory(undefined, 'Mình chưa rõ nhóm ảnh.') },
    });
    const response = await chat('căn này giá bao nhiêu').expect(200);
    expect(response.body).toEqual({
      session: { id },
      reply: 'Đây là các căn khác nhau hay cùng một căn?',
      scope: 'in_scope',
      sources: [],
      related: [],
      criteria: {},
      clarify: {
        needed: true,
        question: 'Đây là các căn khác nhau hay cùng một căn?',
        options: ['Các căn khác nhau', 'Cùng một căn'],
      },
      blocked: false,
      proposals: [],
      pending_actions: [],
    });
  });

  it('calls marketSummary for sale rows and uses the required fallback without rows', async () => {
    fixture.catalogue = () => ({
      status: 200,
      rows: [
        {
          location: 'Quận 7',
          price: 4_000_000_000,
          area: 80,
          property_type: 'Apartment',
          transaction_type: 'Sale',
          name: 'A',
        },
        {
          location: 'Quận 7',
          price: 5_000_000_000,
          area: 80,
          property_type: 'Apartment',
          transaction_type: 'Sale',
          name: 'B',
        },
        {
          location: 'Quận 7',
          price: 6_000_000_000,
          area: 80,
          property_type: 'Apartment',
          transaction_type: 'Sale',
          name: 'C',
        },
      ],
    });
    const response = await chat('Căn số 1 giá này có đắt không').expect(200);
    expect(response.body.reply).toBe(
      'Căn số 1 có giá khoảng 74,3 triệu đồng/m². Theo 3 tin bán cùng loại ở Quận 7 trên TERAVA: giá khoảng 50 triệu đồng đến 75 triệu đồng mỗi m², phổ biến khoảng 63 triệu đồng mỗi m².\nĐây là thông tin theo ảnh bạn gửi, mình chưa xác minh được.',
    );
    expect(response.body.reply).toContain('50 triệu đồng');
    expect(response.body.reply).toContain('75 triệu đồng');
    expect(response.body.reply).toContain('63 triệu đồng');
    fixture.reset();
    fixture.session = () => ({
      status: 200,
      body: { id, status: 'Open', store_transcript: true, messages: photoHistory() },
    });
    fixture.catalogue = () => ({ status: 200, rows: [] });
    const fallback = await chat('Căn số 1 giá này có đắt không').expect(200);
    expect(fallback.body.reply).toContain('chưa có đủ tin cùng loại');
  });

  it('rejects closed and store-mismatched sessions before the model', async () => {
    fixture.session = () => ({ status: 200, body: { id, status: 'Closed', store_transcript: true } });
    await chat('Căn nào rẻ hơn')
      .expect(409)
      .expect((response) => expect(response.body.code).toBe('SESSION_CONFLICT'));
    expect(fixture.requests.some((entry) => entry.url.includes('/v1/chat/completions'))).toBe(false);
    fixture.reset();
    fixture.session = () => ({ status: 200, body: { id, status: 'Open', store_transcript: false } });
    await chat('Căn nào rẻ hơn')
      .expect(409)
      .expect((response) => expect(response.body.code).toBe('SESSION_CONFLICT'));
  });

  it('surfaces a commit error and keeps the no-model guarantee', async () => {
    fixture.commit = (): FixtureResponse => ({ status: 500, body: { code: 'DB_DOWN', message: 'fixture failure' } });
    await chat('Căn nào rẻ hơn').expect(503);
    expect(fixture.requests.some((entry) => entry.url.includes('/v1/chat/completions'))).toBe(false);
  });

  it('uses the latest photo turn, but a later sourced answer blocks ordinary follow-up only', async () => {
    const old = photoHistory([row(1, { price_vnd: 1_000_000_000 }), row(2, { price_vnd: 900_000_000 })]);
    const latest = photoHistory([row(1, { price_vnd: 5_200_000_000 }), row(2, { price_vnd: 4_800_000_000 })]);
    fixture.session = () => ({
      status: 200,
      body: { id, status: 'Open', store_transcript: true, messages: [...old, ...latest] },
    });
    const response = await chat('Căn nào rẻ hơn').expect(200);
    expect(response.body.reply).toContain('4,8 tỷ đồng');
    fixture.reset();
    fixture.session = () => ({
      status: 200,
      body: {
        id,
        status: 'Open',
        store_transcript: true,
        messages: [
          ...photoHistory(),
          { role: 'assistant', content: 'Kết quả catalogue', sources: [{ id: 'x' }], created_at: 'later' },
        ],
      },
    });
    await chat('Giá căn hộ Quận 7 bao nhiêu').expect(200);
    expect(fixture.requests.some((entry) => entry.url.includes('pose_system_ai_commit_chat'))).toBe(true);
    fixture.reset();
    fixture.session = () => ({
      status: 200,
      body: {
        id,
        status: 'Open',
        store_transcript: true,
        messages: [
          ...photoHistory(),
          { role: 'assistant', content: 'Kết quả catalogue', sources: [{ id: 'x' }], created_at: 'later' },
        ],
      },
    });
    const imagePointing = await chat('Căn nào trong ảnh rẻ hơn').expect(200);
    expect(imagePointing.body.reply).toContain('4,8 tỷ đồng');
  });

  it('keeps the normal flow for every photo-like request without eligible photo context', async () => {
    const message = 'Căn nào giá mỗi m² rẻ hơn?';
    const normalFilters = { transaction_type: 'Sale', location: 'Quận 7', maxPrice: 5_000_000_000 };
    const seedCatalogue = () => {
      fixture.model = () => ({
        status: 200,
        body: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  reply: 'Đây là câu trả lời của luồng tìm kiếm.',
                  intent: 'real_estate',
                  needs: [],
                }),
              },
            },
          ],
          usage: {},
        },
      });
      fixture.catalogue = () => ({
        status: 200,
        rows: [
          {
            id: 'normal-1',
            code: 'RV-NORMAL1',
            name: 'Căn hộ Quận 7',
            description: 'Tin kiểm thử',
            cover_id: null,
            area: 70,
            bedrooms: 2,
            price: 5_000_000_000,
            availability: 'Available',
            updated_at: '2026-01-01T00:00:00Z',
            location: 'Quận 7',
            property_type: 'Apartment',
            transaction_type: 'Sale',
            price_period: null,
          },
        ],
      });
    };
    const assertOldFlow = (response: request.Response, requireBackendRequest = true) => {
      expect(response.status).toBe(200);
      expect(response.body.reply).not.toContain('Đây là thông tin theo ảnh bạn gửi');
      expect(response.body.reply).not.toContain('Căn số 2 rẻ hơn:');
      if (requireBackendRequest)
        expect(
          fixture.requests.some((entry) => /\/v1\/chat\/completions|property_public_catalog/u.test(entry.url)),
        ).toBe(true);
      const commits = fixture.requests.filter((entry) => entry.url.includes('pose_system_ai_commit_chat'));
      expect(commits).toHaveLength(1);
      expect(JSON.parse(commits[0].body).p_reply).not.toContain('Đây là thông tin theo ảnh bạn gửi');
    };

    // No photo turn: the ordinary flow must remain responsible for the request.
    fixture.session = () => ({
      status: 200,
      body: {
        id,
        status: 'Open',
        store_transcript: true,
        messages: [],
      },
    });
    seedCatalogue();
    assertOldFlow(await chat(message, { criteria: normalFilters }), false);

    // Guest: the photo shortcut is authenticated-user-only.
    fixture.reset();
    fixture.session = () => ({
      status: 200,
      body: { id, status: 'Open', store_transcript: true, messages: photoHistory() },
    });
    seedCatalogue();
    const guest = await request(fixture.app.getHttpServer())
      .post('/api/ai/chat')
      .set('Origin', 'https://web.example')
      .send({ session_id: id, message, store_transcript: true, criteria: normalFilters });
    assertOldFlow(guest);

    // Property context: property_id alone bypasses the photo shortcut.
    fixture.reset();
    fixture.session = () => ({
      status: 200,
      body: { id, status: 'Open', store_transcript: true, messages: photoHistory() },
    });
    seedCatalogue();
    assertOldFlow(await chat(message, { property_id: id, criteria: normalFilters }));

    // Explicit filters: filters alone bypasses the photo shortcut.
    fixture.reset();
    fixture.session = () => ({
      status: 200,
      body: { id, status: 'Open', store_transcript: true, messages: photoHistory() },
    });
    seedCatalogue();
    assertOldFlow(await chat(message, { filters: normalFilters, criteria: normalFilters }));

    // A later sourced assistant answer blocks ordinary follow-ups.
    fixture.reset();
    fixture.session = () => ({
      status: 200,
      body: {
        id,
        status: 'Open',
        store_transcript: true,
        messages: [...photoHistory(), { role: 'assistant', content: 'Kết quả catalogue', sources: [{ id: 'x' }] }],
      },
    });
    seedCatalogue();
    assertOldFlow(await chat(message, { criteria: normalFilters }));

    // A citation-only listing answer also counts as a later shown listing.
    fixture.reset();
    fixture.session = () => ({
      status: 200,
      body: {
        id,
        status: 'Open',
        store_transcript: true,
        messages: [
          ...photoHistory(),
          { role: 'assistant', content: 'Các lựa chọn gần tiêu chí nhất: [1] Căn X', sources: [] },
        ],
      },
    });
    seedCatalogue();
    assertOldFlow(await chat(message, { criteria: normalFilters }));
  });

  it('does not add a TERAVA note for TERAVA homes and adds one note for a mixed answer', async () => {
    const terava =
      '[Ảnh 1: Căn A, bán căn hộ, 5,2 tỷ đồng, 70 m², 1 phòng ngủ, Quận 7, chưa rõ pháp lý, có trên TERAVA]';
    fixture.session = () => ({
      status: 200,
      body: {
        id,
        status: 'Open',
        store_transcript: true,
        messages: [
          { role: 'user', content: `Đọc ảnh\n${terava}`, created_at: 'same' },
          { role: 'assistant', content: 'Căn số 1: x', sources: [], created_at: 'same' },
        ],
      },
    });
    const teravaResponse = await chat('Căn số 1 giá bao nhiêu').expect(200);
    expect(teravaResponse.body.reply).not.toContain('chưa xác minh được');
    const mixed =
      '[Ảnh 1: Căn A, bán căn hộ, 5,2 tỷ đồng, 70 m², 1 phòng ngủ, Quận 7, chưa rõ pháp lý, có trên TERAVA]\n[Ảnh 2: Căn B, bán căn hộ, 4,8 tỷ đồng, 60 m², 2 phòng ngủ, Quận 7, chưa rõ pháp lý]';
    fixture.reset();
    fixture.session = () => ({
      status: 200,
      body: {
        id,
        status: 'Open',
        store_transcript: true,
        messages: [
          { role: 'user', content: `Đọc ảnh\n${mixed}`, created_at: 'same' },
          { role: 'assistant', content: 'Căn số 1: x\nCăn số 2: y', sources: [], created_at: 'same' },
        ],
      },
    });
    const mixedResponse = await chat('Căn nào rẻ hơn').expect(200);
    expect(mixedResponse.body.reply.match(/chưa xác minh được/g)).toHaveLength(1);
  });
});
