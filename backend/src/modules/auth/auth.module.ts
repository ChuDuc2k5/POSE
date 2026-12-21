import { Module } from '@nestjs/common';
import { AuthController, AuthCookieController, MobileAuthController } from './auth.controller.js';
@Module({ controllers: [AuthController, AuthCookieController, MobileAuthController] })
export class AuthModule {}
