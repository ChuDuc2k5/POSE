import { Controller, Get, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { dispatch, validOrigin, type WebRequest } from '../../common/http.js';
import { authenticatedSession, authClient } from '../auth/session.js';
import { catalogDatabaseError, catalogError, catalogInput, catalogJson } from '../catalog/catalog.service.js';

@Controller('account/lead-behavior')
export class LeadBehaviorController {
  @Get()
  read(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, (request) => preference(request, false));
  }

  @Put()
  save(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, (request) => preference(request, true));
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
    const result = await authClient(session.access).rpc('pose_lead_behavior_preference', { p_enabled: enabled });
    return result.error ? catalogDatabaseError(result.error) : catalogJson(result.data);
  } catch {
    return catalogError('CATALOG_UNAVAILABLE', 'Chưa thể cập nhật cài đặt phân tích hành vi.', 503);
  }
}
