import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';

export type Listing = {
  image: number;
  is_property: boolean;
  readable: boolean;
  code: string | null;
  title: string | null;
  transaction_type: 'Sale' | 'Rent' | null;
  property_type: 'Apartment' | 'House' | 'Land' | 'Villa' | 'Office' | 'Shop' | null;
  price_vnd: number | null;
  area_m2: number | null;
  bedrooms: number | null;
  location: string | null;
  legal: string | null;
};

export type Reading = { listings: Listing[]; relation: 'same' | 'different' | 'unsure' };
export type FixtureResponse = { status: number; body: unknown };
export type RecordedRequest = {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
};

const id = '10000000-0000-4000-8000-000000000001';

export const row = (image: number, overrides: Partial<Listing> = {}): Listing => ({
  image,
  is_property: true,
  readable: true,
  code: null,
  title: 'Căn hộ',
  transaction_type: 'Sale',
  property_type: 'Apartment',
  price_vnd: 5_000_000_000,
  area_m2: 70,
  bedrooms: 2,
  location: 'Quận 7',
  legal: null,
  ...overrides,
});

const webpChunk = (tag: string, data: Buffer) => {
  const header = Buffer.alloc(8);
  header.write(tag, 0, 4, 'ascii');
  header.writeUInt32LE(data.length, 4);
  return Buffer.concat([header, data, Buffer.alloc(data.length % 2)]);
};

async function twoFrameWebp() {
  const frame = await sharp({ create: { width: 80, height: 80, channels: 3, background: 'red' } })
    .webp({ lossless: true })
    .toBuffer();
  let offset = 12;
  let payload: Buffer | undefined;
  while (offset + 8 <= frame.length) {
    const size = frame.readUInt32LE(offset + 4);
    if (frame.toString('ascii', offset, offset + 4) === 'VP8L') payload = frame.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size + (size % 2);
  }
  if (!payload) throw new Error('missing VP8L frame');
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 2;
  vp8x.writeUIntLE(79, 4, 3);
  vp8x.writeUIntLE(79, 7, 3);
  const anim = Buffer.alloc(6);
  const frameHeader = Buffer.alloc(16);
  frameHeader.writeUIntLE(79, 6, 3);
  frameHeader.writeUIntLE(79, 9, 3);
  frameHeader.writeUIntLE(100, 12, 3);
  const anmf = webpChunk('ANMF', Buffer.concat([frameHeader, webpChunk('VP8L', payload)]));
  const body = Buffer.concat([webpChunk('VP8X', vp8x), webpChunk('ANIM', anim), anmf, anmf]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 4, 'ascii');
  riff.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([riff, Buffer.from('WEBP'), body]);
}

export async function createAiImageChatFixture() {
  let app: INestApplication | undefined;
  let provider: Server | undefined;
  const tokenIds = new Map<string, string>();
  let commitCount = 0;
  const fixture = {
    app: undefined as unknown as INestApplication,
    imageBytes: Buffer.alloc(0),
    animatedWebp: Buffer.alloc(0),
    requests: [] as RecordedRequest[],
    reading: { listings: [row(1)], relation: 'same' } as Reading,
    catalogue: undefined as ((url: string) => FixtureResponse) | undefined,
    commit: undefined as ((n: number) => FixtureResponse) | undefined,
    session: undefined as (() => FixtureResponse) | undefined,
    model: undefined as (() => FixtureResponse) | undefined,
    role: 'User',
    reset() {
      this.requests.length = 0;
      this.reading = { listings: [row(1)], relation: 'same' };
      this.catalogue = undefined;
      this.commit = undefined;
      this.session = undefined;
      this.model = undefined;
      this.role = 'User';
      commitCount = 0;
    },
    post(token = 'image-test') {
      return request(this.app.getHttpServer())
        .post('/api/ai/chat/images')
        .set('Origin', 'https://web.example')
        .set('Authorization', `Bearer ${token}`);
    },
    send(n = 1, token = 'image-test') {
      const result = this.post(token);
      for (let index = 1; index <= n; index++) result.attach('images', this.imageBytes, `image-${index}.png`);
      return result.field('store_transcript', 'true');
    },
    sendBuffers(buffers: Buffer[], names = buffers.map((_, index) => `image-${index + 1}.jpg`), token = 'image-test') {
      const result = this.post(token);
      buffers.forEach((buffer, index) => result.attach('images', buffer, names[index]));
      return result.field('store_transcript', 'true');
    },
    userId(token: string) {
      return tokenIds.get(token) || id;
    },
    confirm(body: object, token = 'confirm-test') {
      return request(this.app.getHttpServer())
        .post('/api/ai/chat/images/confirm')
        .set('Origin', 'https://web.example')
        .set('Authorization', `Bearer ${token}`)
        .send(body);
    },
    async close() {
      await app?.close();
      if (provider) await new Promise<void>((resolve) => provider!.close(() => resolve()));
      vi.unstubAllEnvs();
    },
  };

  provider = createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://fixture');
    const query = [...parsed.searchParams.entries()].map(([key, value]) => `${key}=${value}`).join('&');
    const url = parsed.pathname + (query ? `?${query}` : '');
    const token = req.headers.authorization?.replace(/^Bearer\s+/u, '') || '';
    if (token && !tokenIds.has(token))
      tokenIds.set(token, `10000000-0000-4000-8000-${String(tokenIds.size + 1).padStart(12, '0')}`);
    const userId = tokenIds.get(token) || id;
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      fixture.requests.push({ method: req.method || 'GET', url, headers: { ...req.headers }, body });
      const out = (value: unknown, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(value));
      };
      if (parsed.pathname.endsWith('/user'))
        return out({ id: userId, email: 'test@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
      if (parsed.pathname.endsWith('/pose_access_context'))
        return out({ user_id: userId, role: fixture.role, active: true, session_valid: true });
      if (parsed.pathname.includes('/v1/chat/completions')) {
        const response = fixture.model?.() || {
          status: 200,
          body: { choices: [{ message: { content: JSON.stringify(fixture.reading) } }], usage: {} },
        };
        return out(response.body, response.status);
      }
      if (parsed.pathname.includes('/property_public_catalog')) {
        const response = fixture.catalogue?.(url) || { status: 200, rows: [] };
        return out(response.rows, response.status);
      }
      if (parsed.pathname.includes('/rpc/pose_ai_read_session')) {
        const response = fixture.session?.() || { status: 200, body: null };
        return out(response.body, response.status);
      }
      if (parsed.pathname.includes('/rpc/pose_system_ai_read_guest')) {
        const response = fixture.session?.() || { status: 200, body: null };
        return out(response.body, response.status);
      }
      if (parsed.pathname.includes('/rpc/pose_system_ai_commit_chat')) {
        const parsedBody = body ? JSON.parse(body) : {};
        commitCount++;
        const response = fixture.commit?.(commitCount) || { status: 200, body: { id: parsedBody.p_session } };
        return out(response.body, response.status);
      }
      if (parsed.pathname.includes('/ai_request_log')) return out([]);
      return out([]);
    });
  });
  await new Promise<void>((resolve) => provider!.listen(0, '127.0.0.1', resolve));
  const port = (provider.address() as AddressInfo).port;
  vi.stubEnv('SUPABASE_URL', `http://127.0.0.1:${port}`);
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'public');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'secret');
  vi.stubEnv('FRONTEND_URL', 'https://web.example');
  vi.stubEnv('AI_API_URL', `http://127.0.0.1:${port}/v1`);
  vi.stubEnv('NODE_ENV', 'test');
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = module.createNestApplication({ bodyParser: false });
  configureApp(app);
  await app.init();
  fixture.app = app;
  fixture.imageBytes = await sharp({ create: { width: 80, height: 80, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
  fixture.animatedWebp = await twoFrameWebp();
  return fixture;
}

export type AiImageChatFixture = Awaited<ReturnType<typeof createAiImageChatFixture>>;
