/**
 * ============================================================================
 * @VerifiedAuth() — Composable Decorator
 * ============================================================================
 *
 * Telegram WebApp autentifikatsiyasida barcha foydalanuvchilar
 * avtomatik tasdiqlangan hisoblanadi.
 *
 * Bu decorator endi JwtAuthGuard + Swagger dekoratorlarini birlashtiradi.
 * VerifiedEmailGuard OLIB TASHLANDI (Telegram userlar inherently verified).
 *
 * Ishlatish:
 *   @VerifiedAuth()
 *   @Post('create-booking')
 *   async myMethod() { ... }
 */

import { applyDecorators, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';

export function VerifiedAuth() {
  return applyDecorators(
    UseGuards(JwtAuthGuard),
    ApiBearerAuth('access-token'),
    ApiUnauthorizedResponse({
      description: "JWT token noto'g'ri yoki muddati o'tgan",
    }),
  );
}
