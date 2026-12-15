import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { Public } from './decorators/public.decorator.js';
import type { AuthenticatedUser } from './interfaces/jwt-payload.interface.js';

@Controller('api')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  login(@Body() body: { username?: unknown; password?: unknown }) {
    return this.authService.login(body?.username, body?.password);
  }

  @Get('auth/me')
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getMe(user.userId);
  }

  @Post('fcm-tokens')
  @HttpCode(HttpStatus.OK)
  async registerFcmToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { token?: unknown; device_label?: unknown },
  ) {
    await this.authService.registerFcmToken(user.userId, body?.token, body?.device_label);
    return { ok: true };
  }

  @Delete('fcm-tokens')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeFcmToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { token?: unknown },
  ) {
    await this.authService.revokeFcmToken(user.userId, body?.token);
  }
}
