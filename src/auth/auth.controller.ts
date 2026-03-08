/**
 * ============================================================================
 * AUTH CONTROLLER  Telegram WebApp Autentifikatsiya
 * ============================================================================
 *
 * Barcha eski endpointlar (login, register, OTP, Google, Apple) OLIB TASHLANDI.
 *
 * Yangi endpointlar:
 * - POST /auth/telegram-sync  Telegram WebApp initData validatsiya + JWT
 * - POST /auth/refresh  JWT tokenni yangilash
 * - POST /auth/logout  Tizimdan chiqish
 * - POST /auth/logout-all  Barcha qurilmalardan chiqish
 */

import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthService } from './auth.service.js';
import { RefreshTokenDto, TelegramInitDataDto } from './dto/index.js';
import { Auth } from '../common/decorators/index.js';
import { CurrentUser } from '../common/decorators/index.js';
import { User } from '../users/entities/user.entity.js';

/**
 * Auth endpointlari uchun qattiq tezlik cheklash:
 * - short: 5 so'rov / 10 soniya (burst himoyasi)
 * - medium: 10 so'rov / 60 soniya (credential stuffing himoyasi)
 *
 * Global default: short=10/10s, medium=60/60s
 * Auth: short=5/10s, medium=10/60s (6x qattiqroq)
 */
@ApiTags('Auth - Telegram Autentifikatsiya')
@Controller('auth')
@Throttle({
  short: { ttl: 10_000, limit: 5 },
  medium: { ttl: 60_000, limit: 10 },
})
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // ==================== TELEGRAM SYNC ====================

  @Post('telegram-sync')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Telegram WebApp orqali autentifikatsiya',
    description:
      'Telegram Mini App (WebApp) dan olingan `window.Telegram.WebApp.initData` string ni yuboradi. ' +
      'Backend HMAC-SHA256 bilan validatsiya qiladi (BOT_TOKEN orqali). ' +
      "Agar Telegram foydalanuvchi bazada bo'lmasa, avtomatik yaratiladi. " +
      'JWT access + refresh tokenlar qaytariladi.\n\n' +
      '**Xavfsizlik:**\n' +
      "- BOT_TOKEN faqat backend'da saqlanadi, frontendga HECH QACHON yuborilmaydi\n" +
      '- HMAC-SHA256 imzo tekshiruvi (replay attack himoyasi: 5 daqiqa)\n' +
      '- Redis kesh: 15 daqiqa (takroriy crypto hisoblanmaydi)',
  })
  @ApiBody({ type: TelegramInitDataDto })
  @ApiResponse({
    status: 200,
    description: 'Telegram autentifikatsiya muvaffaqiyatli',
    schema: {
      example: {
        user: {
          id: 'uuid',
          telegramId: '123456789',
          firstName: 'Ali',
          lastName: 'Valiyev',
          username: 'ali_valiyev',
          email: null,
          phone: null,
          role: 'user',
          avatarUrl: 'https://t.me/i/userpic/320/...',
          isActive: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        accessToken: 'eyJhbGciOiJIUzI1NiIs...',
        refreshToken: 'eyJhbGciOiJIUzI1NiIs...',
        accessTokenExpiresIn: '1d',
        refreshTokenExpiresIn: '20d',
        isNewUser: true,
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'initData yaroqsiz, muddati tugagan yoki hash mos kelmadi',
  })
  async telegramSync(@Body() dto: TelegramInitDataDto, @Req() req: Request) {
    const userAgent = req.headers['user-agent'];
    const ipAddress = (req.headers['x-forwarded-for'] as string) || req.ip;
    return this.authService.telegramSync(dto.initData, userAgent, ipAddress);
  }

  // ==================== TOKEN YANGILASH ====================

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Access tokenni yangilash',
    description: 'Refresh token orqali yangi access va refresh tokenlar olish',
  })
  @ApiBody({ type: RefreshTokenDto })
  @ApiResponse({
    status: 200,
    description: 'Tokenlar muvaffaqiyatli yangilandi',
  })
  @ApiResponse({ status: 401, description: 'Refresh token yaroqsiz' })
  async refresh(@Body() refreshTokenDto: RefreshTokenDto) {
    return this.authService.refreshTokens(refreshTokenDto);
  }

  // ==================== TIZIMDAN CHIQISH ====================

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Tizimdan chiqish',
    description: 'Refresh tokenni bekor qilish orqali tizimdan chiqish',
  })
  @ApiBody({ type: RefreshTokenDto })
  @ApiResponse({ status: 200, description: 'Muvaffaqiyatli chiqdingiz' })
  async logout(@Body() refreshTokenDto: RefreshTokenDto) {
    return this.authService.logout(refreshTokenDto.refreshToken);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  @Auth()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Barcha qurilmalardan chiqish',
    description: 'Barcha refresh tokenlarni bekor qilish',
  })
  @ApiResponse({ status: 200, description: 'Barcha qurilmalardan chiqdingiz' })
  @ApiResponse({ status: 401, description: 'Avtorizatsiya xatosi' })
  async logoutAll(@CurrentUser() user: User) {
    return this.authService.logoutAll(user.id);
  }
}
