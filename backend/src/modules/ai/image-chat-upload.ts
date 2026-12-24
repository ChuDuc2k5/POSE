import sharp from 'sharp';
import { uuidPattern } from '../../common/catalog.js';
import { WebRequest } from '../../common/http.js';
import { catalogError, catalogMultipart } from '../catalog/catalog.service.js';
import type { ImageMode } from './image-chat.logic.js';

const invalidInput = () => catalogError('INVALID_INPUT', 'Dữ liệu ảnh hoặc biểu mẫu không hợp lệ.', 400);
export async function prepareImages(request: WebRequest) {
  let form: FormData;
  try {
    form = await catalogMultipart(request, 15 * 1024 * 1024 + 100 * 1024);
  } catch (error) {
    return {
      error:
        error instanceof Error && error.message === 'MULTIPART_TOO_LARGE'
          ? catalogError('PAYLOAD_TOO_LARGE', 'Mỗi ảnh tối đa 5 MB.', 413)
          : invalidInput(),
    } as const;
  }
  const keys = [...new Set(form.keys())];
  if (keys.some((key) => !['images', 'message', 'mode', 'session_id', 'store_transcript'].includes(key)))
    return { error: invalidInput() } as const;
  const files = form.getAll('images');
  if (!files.length || files.some((file) => !(file instanceof File))) return { error: invalidInput() } as const;
  if (files.length > 3)
    return { error: catalogError('TOO_MANY_IMAGES', 'Chỉ gửi được tối đa 3 ảnh mỗi lần.', 400) } as const;
  const message = form.get('message'),
    mode = form.get('mode'),
    sessionId = form.get('session_id'),
    store = form.get('store_transcript');
  if (
    (message !== null && (typeof message !== 'string' || message.trim().length > 1000)) ||
    (mode !== null && !['auto', 'separate', 'same'].includes(String(mode))) ||
    (sessionId !== null && (typeof sessionId !== 'string' || !uuidPattern.test(sessionId))) ||
    !['true', 'false'].includes(String(store))
  )
    return { error: invalidInput() } as const;
  const images: Buffer[] = [];
  for (const [index, entry] of files.entries()) {
    const file = entry as File;
    if (file.size > 5 * 1024 * 1024)
      return { error: catalogError('PAYLOAD_TOO_LARGE', 'Mỗi ảnh tối đa 5 MB.', 413) } as const;
    try {
      const source = Buffer.from(await file.arrayBuffer()),
        image = sharp(source, { limitInputPixels: 40_000_000 }),
        meta = await image.metadata();
      const expected: Record<string, string> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
      if (meta.format !== expected[file.type] || (meta.pages || 1) > 1) throw new Error('INVALID_FILE');
      images.push(
        await image
          .rotate()
          .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer(),
      );
    } catch {
      return {
        error: catalogError('INVALID_FILE', `Ảnh ${index + 1} không hợp lệ. Hãy gửi ảnh JPG, PNG hoặc WebP.`, 400),
      } as const;
    }
  }
  return {
    images,
    message: typeof message === 'string' ? message.trim() : '',
    mode: (mode || 'auto') as ImageMode,
    sessionId: typeof sessionId === 'string' ? sessionId : undefined,
    store: store === 'true',
  } as const;
}
