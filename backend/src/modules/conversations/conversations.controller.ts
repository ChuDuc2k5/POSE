import { Controller, Get, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../auth/auth.guard.js';
import { dispatch } from '../../common/http.js';
import * as handlers from './conversations.handlers.js';

@Public()
@Controller('conversations')
export class ConversationsController {
  @Get() list(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.list);
  }
  @Get('unread-count') unread(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.unread);
  }
  @Post() create(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.create);
  }
  @Get(':id/messages') messages(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.messages);
  }
  @Post(':id/messages') message(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.message);
  }
  @Post(':id/images') image(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.image);
  }
  @Post(':id/read') read(@Req() req: Request, @Res() res: Response) {
    return dispatch(req, res, handlers.read);
  }
}
