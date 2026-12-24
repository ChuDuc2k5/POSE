import { Controller, Req, Res, Get, Post, Put, Delete } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../auth/auth.guard.js';
import { dispatch } from '../../common/http.js';
import * as favorites from './customer-favorites.handlers.js';
import * as inquiries from './customer-inquiries.handlers.js';
import * as favoriteStatus from './customer-favorites-status.handlers.js';
import * as favorite from './customer-favorites-id.handlers.js';
import * as guest from './guest-inquiries.handlers.js';
import * as inbox from './admin-inquiries.handlers.js';
import * as customerAppointments from './customer-appointments.handlers.js';
import * as feedback from './customer-feedback.handlers.js';

// Handlers enforce session, role and origin checks to preserve existing error responses.
@Controller()
export class CustomerController {
  @Get('customer/appointments')
  @Public()
  appointments(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, customerAppointments.list);
  }
  @Get('customer/appointments/:id')
  @Public()
  appointment(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, customerAppointments.detail);
  }
  @Post('customer/appointments/:id/cancel')
  @Public()
  cancelAppointment(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, customerAppointments.cancel);
  }
  @Get('customer/appointments/:id/slots')
  @Public()
  appointmentSlots(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, customerAppointments.slots);
  }
  @Post('customer/appointments/:id/reschedule')
  @Public()
  rescheduleAppointment(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, customerAppointments.reschedule);
  }
  @Put('customer/appointments/:id/review')
  @Public()
  reviewAppointment(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, feedback.review);
  }
  @Post('customer/properties/:id/report')
  @Public()
  reportProperty(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, feedback.report);
  }
  @Get('admin/feedback')
  @Public()
  adminFeedback(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, feedback.adminList);
  }
  @Post('admin/property-reports/:id/resolve')
  @Public()
  resolveReport(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, feedback.resolve);
  }
  @Get('guest/inquiries')
  @Public()
  guestList(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, guest.GET);
  }
  @Get('admin/inquiries')
  @Public()
  adminInquiries(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, inbox.GET);
  }
  @Post('admin/inquiries/:id/read')
  @Public()
  readInquiry(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, inbox.READ);
  }
  @Get('customer/favorites')
  @Public()
  listFavorites(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, favorites.GET);
  }
  @Get('customer/inquiries')
  @Public()
  listInquiries(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, inquiries.GET);
  }
  @Get('customer/favorites/status')
  @Public()
  favoriteStatus(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, favoriteStatus.GET);
  }
  @Put('customer/favorites/:id')
  @Public()
  saveFavorite(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, favorite.PUT);
  }
  @Delete('customer/favorites/:id')
  @Public()
  removeFavorite(@Req() request: Request, @Res() response: Response) {
    return dispatch(request, response, favorite.DELETE);
  }
}
