import { Controller, Delete, Get, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../auth/auth.guard.js';
import { dispatch } from '../../common/http.js';
import * as handlers from './notifications.handlers.js';
@Public()
@Controller('notifications')
export class NotificationsController {
  @Get() list(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.list);
  }
  @Post('devices') device(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.device);
  }
  @Delete('devices') removeDevice(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.removeDevice);
  }
  @Delete('devices/:token') removeDevicePath(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.removeDevicePath);
  }
  @Post(':id/read') read(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.read);
  }
  @Post('read-all') readAll(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.readAll);
  }
  @Delete(':id') remove(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.remove);
  }
}
