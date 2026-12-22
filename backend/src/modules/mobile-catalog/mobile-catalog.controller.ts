import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../auth/auth.guard.js';
import { dispatch } from '../../common/http.js';
import * as catalogue from './catalogue.handlers.js';
import * as slots from './slots.handlers.js';

@Controller()
export class MobileCatalogController {
  @Get('mobile/catalog/home')
  @Public()
  home(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, catalogue.home);
  }

  @Get('mobile/catalog/suggest')
  @Public()
  suggest(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, catalogue.suggest);
  }

  @Get('mobile/catalog/search')
  @Public()
  search(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, catalogue.search);
  }

  @Get('mobile/catalog/properties/:id')
  @Public()
  detail(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, catalogue.detail);
  }

  @Get('mobile/appointments/slots')
  @Public()
  slots(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, slots.appointmentSlots);
  }
}
