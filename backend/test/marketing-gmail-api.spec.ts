import { GmailApi, GmailApiHttpError } from '../src/modules/marketing/gmail-api.js';
import { Logger } from '@nestjs/common';

const { completionRpc, systemClientMock } = vi.hoisted(() => {
  const completionRpc = vi.fn();
  return { completionRpc, systemClientMock: vi.fn(() => ({ rpc: completionRpc })) };
});

vi.mock('../src/modules/supabase/supabase.service.js', () => ({ systemClient: systemClientMock }));

import { MarketingEmailWorker, marketingConfig } from '../src/modules/marketing/marketing.worker.js';
import type { MarketingItem } from '../src/modules/marketing/marketing.template.js';

const item: MarketingItem = {
  id: 'mail-1',
  kind: 'Instant',
  reason: 'New',
  email: 'client@example.test',
  name: 'Nguyễn An',
  unsubscribe_token: '11111111-1111-4111-8111-111111111111',
  summary: 'Căn hộ Quận 1',
  properties: [
    {
      id: 'property-1',
      code: 'A1',
      name: 'Căn hộ Nguyễn Huệ',
      location: 'Quận 1, TP.HCM',
      price: 3500000000,
      area: 70,
      bedrooms: 2,
      property_type: 'Apartment',
      transaction_type: 'Sale',
    },
  ],
};

const response = (status: number, body?: unknown) =>
  ({ status, json: vi.fn().mockResolvedValue(body) }) as unknown as Response;

function decodeQuotedPrintable(value: string) {
  const bytes: number[] = [];
  for (let index = 0; index < value.length; index++) {
    if (value[index] === '=' && /^[0-9a-f]{2}$/i.test(value.slice(index + 1, index + 3))) {
      bytes.push(Number.parseInt(value.slice(index + 1, index + 3), 16));
      index += 2;
    } else {
      bytes.push(value.charCodeAt(index));
    }
  }
  return new TextDecoder().decode(Uint8Array.from(bytes));
}

function api() {
  return new GmailApi({ clientId: 'client-id', clientSecret: 'client-secret', refreshToken: 'refresh-token' });
}

function config() {
  return {
    ...marketingConfig(),
    enabled: true,
    user: 'sender@example.test',
    baseUrl: 'https://terava.test',
  };
}

describe('Gmail API marketing delivery', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    completionRpc.mockReset();
    process.env.MARKETING_EMAIL_ENABLED = 'true';
    process.env.SUPABASE_URL = 'https://supabase.test';
    process.env.SUPABASE_SECRET_KEY = 'secret';
    delete process.env.GMAIL_SMTP_APP_PASSWORD;
    process.env.GMAIL_SMTP_USER = ' sender@example.test ';
    process.env.GMAIL_API_CLIENT_ID = ' client-id ';
    process.env.GMAIL_API_CLIENT_SECRET = ' client-secret ';
    process.env.GMAIL_API_REFRESH_TOKEN = ' refresh-token ';
  });

  afterEach(() => {
    for (const key of [
      'MARKETING_EMAIL_ENABLED',
      'SUPABASE_URL',
      'SUPABASE_SECRET_KEY',
      'GMAIL_SMTP_APP_PASSWORD',
      'GMAIL_SMTP_USER',
      'GMAIL_API_CLIENT_ID',
      'GMAIL_API_CLIENT_SECRET',
      'GMAIL_API_REFRESH_TOKEN',
    ])
      delete process.env[key];
  });

  it('uses the complete trimmed API configuration and supports SMTP fallback', () => {
    expect(marketingConfig()).toMatchObject({
      enabled: true,
      user: 'sender@example.test',
      gmailApi: { clientId: 'client-id', clientSecret: 'client-secret', refreshToken: 'refresh-token' },
    });

    delete process.env.GMAIL_API_REFRESH_TOKEN;
    process.env.GMAIL_SMTP_APP_PASSWORD = ' app password ';
    expect(marketingConfig()).toMatchObject({ enabled: true, pass: 'apppassword', gmailApi: undefined });

    delete process.env.GMAIL_SMTP_APP_PASSWORD;
    expect(marketingConfig().enabled).toBe(false);
  });

  it('caches the token and composes the Vietnamese MIME message with both unsubscribe headers', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(200, { access_token: 'access-1', expires_in: 3600 }))
      .mockResolvedValueOnce(response(200))
      .mockResolvedValueOnce(response(200));
    vi.stubGlobal('fetch', fetchMock);
    const client = api();
    const options = {
      from: { name: 'TERAVA', address: 'sender@example.test' },
      to: item.email,
      subject: 'Căn mới phù hợp với bạn: Căn hộ Nguyễn Huệ',
      html: '<p>Xin chào Nguyễn An</p>',
      text: 'Xin chào Nguyễn An',
      headers: {
        'List-Unsubscribe': '<https://terava.test/unsubscribe>',
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    };

    await client.send(options);
    await client.send(options);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const body = JSON.parse(fetchMock.mock.calls[1][1].body as string);
    const raw = Buffer.from(body.raw, 'base64url').toString('utf8');
    expect(raw).toContain('sender@example.test');
    expect(raw).toContain('client@example.test');
    expect(raw).toContain('List-Unsubscribe: <https://terava.test/unsubscribe>');
    expect(raw).toContain('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
    const subject = /^Subject: (.*(?:\r\n[ \t].*)*)/m.exec(raw)![1].replace(/\?=\s+=\?/g, '?==?');
    const words = [...subject.matchAll(/=\?UTF-8\?([QB])\?(.*?)\?=/gi)].map(([, encoding, text]) =>
      encoding.toUpperCase() === 'B'
        ? Buffer.from(text, 'base64').toString('utf8')
        : decodeQuotedPrintable(text.replaceAll('_', ' ')),
    );
    expect(words.join('')).toBe(options.subject);
    const decoded = decodeQuotedPrintable(raw);
    expect(decoded).toContain('Xin chào Nguyễn An');
    expect(decoded).toContain('<p>Xin chào Nguyễn An</p>');
  });

  it('refreshes the token inside the final 60 seconds of its lifetime', async () => {
    const now = Date.now();
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(now);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(200, { access_token: 'access-1', expires_in: 61 }))
      .mockResolvedValueOnce(response(200))
      .mockResolvedValueOnce(response(200, { access_token: 'access-2', expires_in: 3600 }))
      .mockResolvedValueOnce(response(200));
    vi.stubGlobal('fetch', fetchMock);
    const client = api();
    const options = { from: 'sender@example.test', to: item.email, subject: 'Chào bạn', text: 'Nội dung' };

    await client.send(options);
    dateNow.mockReturnValue(now + 2000);
    await client.send(options);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect((fetchMock.mock.calls[2][1].body as URLSearchParams).get('refresh_token')).toBe('refresh-token');
  });

  it('refreshes once after 401 and reports the second HTTP status', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(200, { access_token: 'access-1', expires_in: 3600 }))
      .mockResolvedValueOnce(response(401))
      .mockResolvedValueOnce(response(200, { access_token: 'access-2', expires_in: 3600 }))
      .mockResolvedValueOnce(response(200));
    vi.stubGlobal('fetch', fetchMock);
    await api().send({
      from: 'sender@example.test',
      to: item.email,
      subject: 'Chào bạn',
      text: 'Nội dung',
      html: '<p>Nội dung</p>',
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect((fetchMock.mock.calls[3][1].headers as Record<string, string>).Authorization).toBe('Bearer access-2');

    const second = vi
      .fn()
      .mockResolvedValueOnce(response(200, { access_token: 'access-1', expires_in: 3600 }))
      .mockResolvedValueOnce(response(401))
      .mockResolvedValueOnce(response(200, { access_token: 'access-2', expires_in: 3600 }))
      .mockResolvedValueOnce(response(401));
    vi.stubGlobal('fetch', second);
    await expect(
      api().send({ from: 'sender@example.test', to: item.email, subject: 'Chào bạn', text: 'Nội dung' }),
    ).rejects.toMatchObject({
      status: 401,
    });
  });

  it.each([403, 500])('maps HTTP %s to a Gmail status error', async (status) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(response(200, { access_token: 'access-1', expires_in: 3600 }))
        .mockResolvedValueOnce(response(status)),
    );
    await expect(
      api().send({ from: 'sender@example.test', to: item.email, subject: 'Chào bạn', text: 'Nội dung' }),
    ).rejects.toEqual(new GmailApiHttpError(status));
  });

  it('keeps the row Sending when the send request times out', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(200, { access_token: 'access-1', expires_in: 3600 }))
      .mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'));
    vi.stubGlobal('fetch', fetchMock);
    const worker = new MarketingEmailWorker();
    (worker as unknown as { gmailApi: GmailApi }).gmailApi = api();
    completionRpc.mockReturnValue({ abortSignal: vi.fn().mockResolvedValue({ error: null }) });

    await (
      worker as unknown as { send: (item: MarketingItem, config: ReturnType<typeof marketingConfig>) => Promise<void> }
    ).send(item, config());

    expect(completionRpc).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not claim when the token cannot be fetched, and does not log secrets', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('client-secret refresh-token client@example.test'));
    vi.stubGlobal('fetch', fetchMock);
    completionRpc.mockImplementation((name: string) => ({
      abortSignal: vi.fn().mockResolvedValue(name === 'pose_system_marketing_plan' ? { error: null } : { data: [] }),
    }));
    const warning = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const worker = new MarketingEmailWorker();
    (worker as unknown as { gmailApi: GmailApi }).gmailApi = api();

    await worker.tick();
    await worker.tick();

    expect(completionRpc).toHaveBeenCalledWith('pose_system_marketing_plan', expect.anything());
    expect(completionRpc).not.toHaveBeenCalledWith('pose_system_marketing_claim', expect.anything());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(warning).toHaveBeenCalledOnce();
    const logged = warning.mock.calls.flat().join(' ');
    expect(logged).toContain('GMAIL_TOKEN_UNREACHABLE');
    expect(logged).not.toMatch(/client-secret|refresh-token|client@example/);
  });

  it('sends the claimed queue, recording a refusal without stopping the next emails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(200, { access_token: 'access-1', expires_in: 3600 }))
      .mockResolvedValueOnce(response(403))
      .mockResolvedValueOnce(response(200));
    vi.stubGlobal('fetch', fetchMock);
    const items = [item, { ...item, id: 'broken', properties: [] }, { ...item, id: 'mail-3' }];
    completionRpc.mockImplementation((name: string) => ({
      abortSignal: vi
        .fn()
        .mockResolvedValue({ error: null, data: name === 'pose_system_marketing_claim' ? { items } : null }),
    }));
    const worker = new MarketingEmailWorker();
    (worker as unknown as { gmailApi: GmailApi }).gmailApi = api();

    await worker.tick();

    const completed = completionRpc.mock.calls
      .filter(([name]) => name === 'pose_system_marketing_complete')
      .map(([, args]) => [args.p_id, args.p_sent, args.p_error]);
    expect(completed).toEqual([
      ['mail-1', false, 'GMAIL_403'],
      ['broken', false, 'GMAIL_SEND_FAILED'],
      ['mail-3', true, null],
    ]);
  });
});
