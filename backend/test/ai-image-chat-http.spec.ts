import request from 'supertest';
import { createAiImageChatFixture, row, type AiImageChatFixture } from './ai-image-chat.fixture.js';

const id = '10000000-0000-4000-8000-000000000001';

describe('AI image chat HTTP', () => {
  let fixture: AiImageChatFixture;
  let testNumber = 0;
  let token = '';

  beforeAll(async () => {
    fixture = await createAiImageChatFixture();
  });
  afterAll(async () => {
    await fixture?.close();
  });
  beforeEach(() => {
    testNumber++;
    token = `image-${testNumber}`;
    fixture.reset();
  });

  const post = () => fixture.post(token);
  const send = (count = 1) => fixture.send(count, token);
  const confirm = (body: object, confirmToken = `confirm-${testNumber}`) => fixture.confirm(body, confirmToken);

  it('1 wrong origin 403', async () => {
    await send().set('Origin', 'https://evil.example').expect(403);
  });
  it('2 guest 401', async () => {
    await post().unset('Authorization').expect(401);
  });
  it('3 Sales 403', async () => {
    fixture.role = 'Sales';
    await send().expect(403);
  });
  it('4 11th image request 429', async () => {
    for (let index = 0; index < 10; index++) await send();
    await send().expect(429);
  });
  it('5 31st confirm 429', async () => {
    for (let index = 0; index < 30; index++)
      await confirm({ session_id: id, listings: [row(1)], mode: 'same', store_transcript: true });
    await confirm({ session_id: id, listings: [row(1)], mode: 'same', store_transcript: true }).expect(429);
  });
  it('6 unknown form field', async () => {
    await send().field('unknown', 'x').expect(400);
  });
  it('7 no image', async () => {
    await post().field('store_transcript', 'true').expect(400);
  });
  it('8 four images TOO_MANY_IMAGES', async () => {
    await send(4)
      .expect(400)
      .expect((response) => expect(response.body.code).toBe('TOO_MANY_IMAGES'));
  });
  it('11 PNG declared as JPEG invalid', async () => {
    await post().attach('images', fixture.imageBytes, 'x.jpg').field('store_transcript', 'true').expect(400);
  });
  it('12 animated WebP invalid', async () => {
    await post().attach('images', fixture.animatedWebp, 'x.webp').field('store_transcript', 'true').expect(400);
  });
  it('20 Sale versus Rent has no price highlight', async () => {
    fixture.reading = {
      listings: [row(1), row(2, { transaction_type: 'Rent', price_vnd: 15_000_000 })],
      relation: 'different',
    };
    const response = await send(2).expect(200);
    expect(response.body.comparison.highlights.some((item: { kind: string }) => item.kind.includes('price'))).toBe(
      false,
    );
  });
  it('22 unsure needs grouping and no catalogue request', async () => {
    fixture.reading = { listings: [row(1), row(2)], relation: 'unsure' };
    const response = await send(2).expect(200);
    expect(response.body.status).toBe('needs_grouping');
    expect(response.body.clarify.needed).toBe(true);
    expect(fixture.requests.some((entry) => entry.url.includes('/property_public_catalog'))).toBe(false);
  });
  it('23 separate mode overrides same', async () => {
    fixture.reading = { listings: [row(1), row(2)], relation: 'same' };
    const response = await send(2).field('mode', 'separate').expect(200);
    expect(response.body.relation).toBe('different');
  });
  it('25 confirm rejects extra keys, wrong numbering, and four listings', async () => {
    await confirm({
      session_id: id,
      listings: [{ ...row(1), extra: true }],
      mode: 'same',
      store_transcript: true,
    }).expect(400);
    await confirm({ session_id: id, listings: [row(2)], mode: 'same', store_transcript: true }).expect(400);
    await confirm({
      session_id: id,
      listings: [row(1), row(2), row(3), row(4)],
      mode: 'same',
      store_transcript: true,
    }).expect(400);
  });
  it('27 not a property', async () => {
    fixture.reading = { listings: [row(1, { is_property: false })], relation: 'same' };
    const response = await send().expect(200);
    expect(response.body.status).toBe('not_property');
  });
  it('28 all blurred', async () => {
    fixture.reading = { listings: [row(1, { readable: false })], relation: 'same' };
    const response = await send().expect(200);
    expect(response.body.status).toBe('unreadable');
  });
  it('29 clear photo without facts asks for ad text', async () => {
    fixture.reading = {
      listings: [row(1, { title: null, price_vnd: null, area_m2: null, bedrooms: null, location: null })],
      relation: 'same',
    };
    const response = await send().expect(200);
    expect(response.body.reply).toContain('nội dung tin đăng');
  });
  it('32 unknown area has area_unknown answer', async () => {
    fixture.reading = { listings: [row(1, { location: 'Khu vực không tồn tại' })], relation: 'same' };
    const response = await send().expect(200);
    expect(response.body.reply).toContain('chưa nhận ra khu vực');
  });
  it('33 model 500 returns AI_UNAVAILABLE', async () => {
    fixture.reading = { listings: [], relation: 'same' };
    fixture.model = () => ({ status: 500, body: { error: 'fixture failure' } });
    await send().expect(503);
  });
  it('34 wrong model numbering returns 503', async () => {
    fixture.reading = { listings: [row(2)], relation: 'same' };
    await send().expect(503);
  });
  it('45 old chat rejects an extra key', async () => {
    await request(fixture.app.getHttpServer())
      .post('/api/ai/chat')
      .set('Origin', 'https://web.example')
      .set('Authorization', 'Bearer old-user')
      .send({ message: 'nhà', extra: true })
      .expect(400);
  });
});
