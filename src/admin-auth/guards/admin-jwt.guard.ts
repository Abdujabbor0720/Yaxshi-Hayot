/**
 * ============================================================================
 * ADMIN JWT GUARD — Passport "admin-jwt" strategy ishlatadi
 * ============================================================================
 *
 * User JwtAuthGuard("jwt") dan ALOHIDA.
 * Faqat ADMIN_JWT_SECRET bilan imzolangan tokenlarni qabul qiladi.
 *
 * Ishlatish:
 *   @UseGuards(AdminJwtGuard)
 *   yoki
 *   @AdminAuth() composite decorator orqali
 */

import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class AdminJwtGuard extends AuthGuard('admin-jwt') {
  handleRequest(err: any, user: any, _info: any) {
    if (err || !user) {
      throw (
        err ||
        new UnauthorizedException(
          'Admin autentifikatsiyasi muvaffaqiyatsiz. ' +
            'Yaroqli admin JWT token talab qilinadi.',
        )
      );
    }
    return user;
  }
}
