import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { WebRequest, validOrigin } from '../../common/http.js';
import { catalogDatabaseError, catalogError, catalogInput } from '../catalog/catalog.service.js';
import { consumeAttempt } from '../auth/session.js';
import { structured, providerConfig } from './llm.js';
import { prompt } from './prompts.js';
import { setAiRequestSession } from './request-log.js';
import { identity, readSession, unavailable } from './ai.service.js';
import { isAbusive } from './guard.js';
import { questionPreview } from './privacy.js';
import { cleanImageListings } from './image-chat.logic.js';
import { prepareImages } from './image-chat-upload.js';
import { answerImageChat, commitAbusive, type ImageChatInput } from './image-chat-answer.js';

const listingSchema = z.object({
  image: z.number(),
  is_property: z.boolean(),
  readable: z.boolean(),
  code: z.string().nullable(),
  title: z.string().nullable(),
  transaction_type: z.enum(['Sale', 'Rent']).nullable(),
  property_type: z.enum(['Apartment', 'House', 'Land', 'Villa', 'Office', 'Shop']).nullable(),
  price_vnd: z.number().nullable(),
  area_m2: z.number().nullable(),
  bedrooms: z.number().nullable(),
  location: z.string().nullable(),
  legal: z.string().nullable(),
});
const readingSchema = z.object({ listings: z.array(listingSchema), relation: z.enum(['same', 'different', 'unsure']) });
const confirmSchema = z
  .object({
    session_id: z.string().uuid(),
    listings: z.array(listingSchema.strict()).min(1).max(3),
    mode: z.enum(['separate', 'same']),
    message: z.string().trim().max(1000).optional(),
    store_transcript: z.boolean(),
  })
  .strict();
const invalidInput = () => catalogError('INVALID_INPUT', 'Dữ liệu ảnh hoặc biểu mẫu không hợp lệ.', 400);
const conflict = () =>
  catalogError('SESSION_CONFLICT', 'Lựa chọn lưu áp dụng cho cả phiên; hãy bắt đầu phiên mới để thay đổi.', 409);
const imageMessages = (images: Buffer[]) => [
  { role: 'system' as const, content: prompt('image-listings').text },
  {
    role: 'user' as const,
    content: images.flatMap((image, index) => [
      { type: 'text' as const, text: `Ảnh ${index + 1}` },
      {
        type: 'image_url' as const,
        image_url: { url: `data:image/jpeg;base64,${image.toString('base64')}`, detail: 'high' as const },
      },
    ]),
  },
];

@Injectable()
export class ImageChatService {
  async images(request: WebRequest) {
    return this.handle(request, false);
  }
  async confirm(request: WebRequest) {
    return this.handle(request, true);
  }
  private async handle(request: WebRequest, confirmation: boolean) {
    try {
      if (!validOrigin(request)) return catalogError('INVALID_ORIGIN', 'Yêu cầu không hợp lệ.', 403);
      const who = await identity();
      if (who.error) return who.error;
      if (!who.session) return catalogError('UNAUTHENTICATED', 'Vui lòng đăng nhập để gửi ảnh cho trợ lý.', 401);
      if (!consumeAttempt(confirmation ? 'ai-image-confirm' : 'ai-image', who.session.user.id, confirmation ? 30 : 10))
        return catalogError('RATE_LIMIT', 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.', 429);
      let input: ImageChatInput & { sessionProvided: boolean; images?: Buffer[] };
      if (confirmation) {
        const parsed = await catalogInput(request);
        if (parsed.error) return parsed.error;
        const checked = confirmSchema.safeParse(parsed.input);
        if (!checked.success || checked.data.listings.some((row, index) => row.image !== index + 1))
          return invalidInput();
        input = {
          listings: cleanImageListings({ listings: checked.data.listings }, checked.data.listings.length),
          relation: checked.data.mode === 'same' ? 'same' : 'different',
          mode: checked.data.mode,
          message: checked.data.message || (checked.data.mode === 'same' ? 'Cùng một căn' : 'Các căn khác nhau'),
          sessionId: checked.data.session_id,
          sessionProvided: true,
          store: checked.data.store_transcript,
        };
      } else {
        const prepared = await prepareImages(request);
        if ('error' in prepared) return prepared.error;
        input = {
          listings: [],
          relation: 'unsure',
          mode: prepared.mode,
          message: prepared.message,
          sessionId: prepared.sessionId || crypto.randomUUID(),
          sessionProvided: Boolean(prepared.sessionId),
          store: prepared.store,
          images: prepared.images,
        };
      }
      const prior = input.sessionProvided ? await readSession(input.sessionId, who) : { data: null, error: null };
      if (prior.error?.code === 'P0002') input.sessionId = crypto.randomUUID();
      else if (prior.error) return catalogDatabaseError(prior.error);
      if (prior.data && (prior.data.status === 'Closed' || prior.data.store_transcript !== input.store))
        return conflict();
      setAiRequestSession(input.sessionId, crypto.randomUUID(), questionPreview(input.message));
      if (isAbusive(input.message)) return await commitAbusive(who, input);
      if (!confirmation) {
        const vision = await structured(
          readingSchema,
          'image_listings',
          imageMessages(input.images!),
          process.env.AI_VISION_MODEL?.trim() || providerConfig().model,
          1200,
          45_000,
        );
        input.listings = cleanImageListings(vision, input.images!.length);
        input.relation = vision.relation;
      }
      return await answerImageChat(who, input);
    } catch (error) {
      console.warn(
        JSON.stringify({ event: 'image_chat_failed', error: error instanceof Error ? error.message : 'unknown' }),
      );
      return unavailable();
    }
  }
}
