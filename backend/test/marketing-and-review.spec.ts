const { completionRpc, systemClientMock } = vi.hoisted(() => {
  const completionRpc = vi.fn();
  return { completionRpc, systemClientMock: vi.fn(() => ({ rpc: completionRpc })) };
});

vi.mock('../src/modules/supabase/supabase.service.js', () => ({ systemClient: systemClientMock }));

import { buildMarketingEmail, formatPrice, type MarketingItem } from '../src/modules/marketing/marketing.template.js';
import { MarketingEmailWorker, marketingConfig } from '../src/modules/marketing/marketing.worker.js';
import { reviewMessages, sanitizeReview } from '../src/modules/leads/lead-review.js';
import { selectionMessages, sanitizeSelection } from '../src/modules/marketing/marketing.selector.js';

const item: MarketingItem = {
  id: 'o1',
  kind: 'Instant',
  reason: 'New',
  email: 'client@example.test',
  name: '<b>An</b>',
  unsubscribe_token: '11111111-1111-4111-8111-111111111111',
  summary: 'Quan tâm căn hộ ở Quận 1',
  properties: [
    {
      id: 'p1',
      code: 'X',
      name: 'Căn <X>',
      location: 'Quận 1, TP.HCM',
      price: 3500000000,
      area: 70,
      bedrooms: 2,
      property_type: 'Apartment',
      transaction_type: 'Sale',
    },
  ],
};

describe('marketing email template', () => {
  it('escapes content and links to the listing and unsubscribe page', () => {
    const mail = buildMarketingEmail(item, 'https://terava.test/');
    expect(mail.subject).toBe('Căn mới phù hợp với bạn: Căn <X>');
    expect(mail.html).toContain('Căn &lt;X&gt;');
    expect(mail.html).toContain('Xin chào &lt;b&gt;An&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>An</b>');
    expect(mail.html).toContain('https://terava.test/properties/p1');
    expect(mail.unsubscribeUrl).toBe('https://terava.test/unsubscribe?token=11111111-1111-4111-8111-111111111111');
    expect(mail.oneClickUrl).toBe(
      'https://terava.test/api/marketing/unsubscribe?token=11111111-1111-4111-8111-111111111111',
    );
    expect(mail.text).toContain('3,5 tỷ');
  });

  it('formats prices for sale and rent', () => {
    expect(formatPrice(3500000000, 'Sale')).toBe('3,5 tỷ');
    expect(formatPrice(15000000, 'Rent')).toBe('15 triệu/tháng');
    expect(formatPrice(null, 'Sale')).toBe('Giá liên hệ');
  });

  it('writes a digest subject with the listing count', () => {
    const digest = {
      ...item,
      kind: 'Digest' as const,
      reason: 'Digest' as const,
      properties: [...item.properties, ...item.properties],
    };
    expect(buildMarketingEmail(digest, 'https://terava.test').subject).toBe(
      '2 gợi ý bất động sản dành cho bạn tuần này',
    );
  });
});

describe('marketing email worker completion', () => {
  it('retries completion after SMTP success without sending again', async () => {
    const abortSignal = vi
      .fn()
      .mockResolvedValueOnce({ error: { code: 'RPC_UNAVAILABLE' } })
      .mockResolvedValueOnce({
        error: { code: 'RPC_UNAVAILABLE' },
      })
      .mockResolvedValueOnce({ error: null });
    completionRpc.mockReturnValue({ abortSignal });
    const worker = new MarketingEmailWorker();
    const sendMail = vi.fn().mockResolvedValue(undefined);
    (worker as unknown as { transport: { sendMail: typeof sendMail } }).transport = { sendMail };

    await (
      worker as unknown as { send: (item: MarketingItem, config: ReturnType<typeof marketingConfig>) => Promise<void> }
    ).send(item, { ...marketingConfig(), user: 'sender@example.test', baseUrl: 'https://terava.test' });

    expect(sendMail).toHaveBeenCalledOnce();
    expect(completionRpc).toHaveBeenCalledTimes(3);
    expect(completionRpc).toHaveBeenCalledWith('pose_system_marketing_complete', {
      p_id: 'o1',
      p_sent: true,
      p_error: null,
    });
  });
});

describe('AI behaviour review output', () => {
  it('bounds model output to what the database accepts', () => {
    const saved = sanitizeReview({
      create: true,
      temperature: 'HOT',
      reason: 'Khách hỏi giá, gọi 0912345678 hoặc mail a@b.vn',
      interests: {
        property_types: ['Apartment', 'Apartment'],
        locations: ['Quận 1', 'Q', 'Quận 1', 'Thủ Đức', 'Quận 7', 'Quận 2', 'Quận 3', 'Quận 4'],
        transaction_type: 'Sale',
        price_min: 5000000000,
        price_max: 3000000000.4,
        bedrooms: 200,
        summary: '',
      },
    });
    expect(saved.decision.reason).not.toContain('0912345678');
    expect(saved.decision.reason).not.toContain('a@b.vn');
    expect(saved.profile).toEqual({
      property_types: ['Apartment'],
      locations: ['Quận 1', 'Thủ Đức', 'Quận 7', 'Quận 2', 'Quận 3'],
      transaction_type: 'Sale',
      price_min: 3000000000,
      price_max: 5000000000,
      bedrooms: null,
      summary: null,
    });
  });

  it('gives the model behaviour data without identity', () => {
    const messages = reviewMessages({
      user_id: 'u1',
      property_id: 'p1',
      score: 45,
      signals: { view: 10, chat_price: 20 },
      property: { code: 'X', price: 1 },
      interactions: [],
    });
    expect(messages[1].content).toContain('hỏi giá trong chatbot');
    expect(messages[1].content).not.toContain('u1');
  });
});

describe('AI listing selection for email', () => {
  const interests = {
    property_types: ['Apartment' as const],
    locations: ['Quận 1'],
    transaction_type: 'Sale' as const,
    price_min: 3e9,
    price_max: 4e9,
    bedrooms: 2,
    summary: 'Căn hộ Quận 1',
  };
  const selectionItem = (kind: 'Instant' | 'Digest', max: number) => ({
    id: 's1',
    kind,
    reason: kind === 'Instant' ? ('New' as const) : ('Digest' as const),
    max_picks: max,
    interests: [{ code: 'X', name: 'Căn X', actions: ['chat_price', 'favorite'], days: 2 }],
    candidates: [{ code: 'Y' }, { code: 'Z' }],
  });

  it('keeps only offered codes, once each, within the limit, and strips contact details', () => {
    const chosen = sanitizeSelection(selectionItem('Digest', 5), {
      picks: [
        { code: 'Q', reason: 'Không có trong danh sách' },
        { code: 'Z', reason: 'Giống căn X, gọi 0912345678' },
        { code: 'Z', reason: 'Lặp lại' },
        { code: 'Y', reason: 'ok' },
        { code: 'Y', reason: 'Cùng khu với căn X' },
      ],
      interests,
    });
    expect(chosen.picks.map((p) => p.code)).toEqual(['Z', 'Y']);
    expect(chosen.picks[0].reason).not.toContain('0912345678');
    expect(
      sanitizeSelection(selectionItem('Instant', 1), {
        picks: [
          { code: 'Y', reason: 'Hợp nhu cầu' },
          { code: 'Z', reason: 'Hợp nhu cầu' },
        ],
        interests,
      }).picks,
    ).toHaveLength(1);
  });

  it('describes interest strength to the model in words, without identity', () => {
    const [system, data] = selectionMessages(selectionItem('Instant', 1));
    expect(system.content).toContain('Chọn tối đa 1 căn');
    expect(data.content).toContain('hỏi giá');
    expect(data.content).not.toContain('s1');
  });

  it('shows the agent reason under each listing', () => {
    const mail = buildMarketingEmail(
      { ...item, properties: [{ ...item.properties[0], pick_reason: 'Cùng khu với <căn X>' }] },
      'https://terava.test',
    );
    expect(mail.html).toContain('Vì sao gợi ý: Cùng khu với &lt;căn X&gt;');
    expect(mail.text).toContain('Vì sao gợi ý: Cùng khu với <căn X>');
  });
});
