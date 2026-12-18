import { Controller, Get, Post, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../auth/auth.guard.js';
import { uuidPattern } from '../../common/catalog.js';
import { dispatch, validOrigin, type WebRequest } from '../../common/http.js';
import { authenticatedSession, authClient } from '../auth/session.js';
import { catalogDatabaseError, catalogError, catalogInput, catalogJson } from '../catalog/catalog.service.js';
import { systemClient } from '../supabase/supabase.service.js';

@Controller('account/marketing-email')
export class MarketingPreferenceController {
  @Get()
  read(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, (request) => preference(request, false));
  }

  @Put()
  save(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, (request) => preference(request, true));
  }
}

@Controller('marketing/unsubscribe')
export class MarketingUnsubscribeController {
  // The token is the credential: it works from a mail client's one-click POST without a session or origin.
  @Post()
  @Public()
  unsubscribe(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, unsubscribe);
  }
}

async function preference(request: WebRequest, write: boolean) {
  if (write && !validOrigin(request)) return catalogError('INVALID_ORIGIN', 'Yêu cầu không hợp lệ.', 403);
  try {
    const session = await authenticatedSession();
    if (!session) return catalogError('UNAUTHORIZED', 'Vui lòng đăng nhập.', 401);
    if (session.role !== 'User') return catalogError('FORBIDDEN', 'Cài đặt dành cho khách hàng.', 403);
    let enabled: boolean | undefined;
    if (write) {
      const parsed = await catalogInput(request);
      if (parsed.error) return parsed.error;
      if (Object.keys(parsed.input).length !== 1 || typeof parsed.input.enabled !== 'boolean')
        return catalogError('INVALID_INPUT', 'Lựa chọn không hợp lệ.', 400);
      enabled = parsed.input.enabled;
    }
    const result = await authClient(session.access).rpc('pose_marketing_email_preference', { p_enabled: enabled });
    if (result.error?.message?.includes('BEHAVIOR_REQUIRED'))
      return catalogError(
        'BEHAVIOR_REQUIRED',
        'Bật “Cá nhân hóa tư vấn bất động sản” trước khi nhận email gợi ý.',
        400,
      );
    if (result.error?.message?.includes('EMAIL_REQUIRED'))
      return catalogError('EMAIL_REQUIRED', 'Tài khoản cần có email đã xác minh để nhận email gợi ý.', 400);
    return result.error ? catalogDatabaseError(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('CATALOG_UNAVAILABLE', 'Chưa thể cập nhật cài đặt email gợi ý.', 503);
  }
}

async function unsubscribe(request: WebRequest) {
  try {
    let token = new URL(request.url).searchParams.get('token') || '';
    if (!token && request.headers.get('content-type')?.includes('application/json')) {
      const parsed = await catalogInput(request);
      if (parsed.error) return parsed.error;
      token = typeof parsed.input.token === 'string' ? parsed.input.token : '';
    }
    if (!uuidPattern.test(token)) return catalogError('INVALID_TOKEN', 'Liên kết hủy nhận email không hợp lệ.', 400);
    const result = await systemClient().rpc('pose_system_marketing_unsubscribe', { p_token: token });
    if (result.error) return catalogDatabaseError(result.error);
    // Unknown or already used tokens answer the same way, so tokens cannot be probed.
    return catalogJson({ unsubscribed: true });
  } catch {
    return catalogError('CATALOG_UNAVAILABLE', 'Chưa thể hủy nhận email. Vui lòng thử lại.', 503);
  }
}
