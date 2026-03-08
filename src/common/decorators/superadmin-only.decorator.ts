/**
 * ============================================================================
 * @SuperadminOnly() — Composable Decorator
 * ============================================================================
 *
 * JwtAuthGuard + SuperadminGuard + IpWhitelistGuard + Swagger dekoratorlarini
 * bitta decorator'ga birlashtiradi.
 *
 * Ishlatish:
 *   @SuperadminOnly()
 *   @Get('secret-endpoint')
 *   async myMethod() { ... }
 */

import { applyDecorators, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { SuperadminGuard } from '../guards/superadmin.guard.js';
import { IpWhitelistGuard } from '../guards/ip-whitelist.guard.js';

export function SuperadminOnly() {
  return applyDecorators(
    UseGuards(JwtAuthGuard, SuperadminGuard, IpWhitelistGuard),
    ApiBearerAuth('access-token'),
    ApiUnauthorizedResponse({
      description: "JWT token noto'g'ri yoki muddati o'tgan",
    }),
    ApiForbiddenResponse({
      description: 'Faqat Superadmin uchun / IP ruxsat etilmagan',
    }),
  );
}
