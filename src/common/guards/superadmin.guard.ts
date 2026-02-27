/**
 * ============================================================================
 * SUPERADMIN GUARD — Faqat Superadmin huquqi
 * ============================================================================
 *
 * Bu guard faqat role === 'superadmin' bo'lgan foydalanuvchilarga
 * kirish huquqini beradi. Admin va oddiy foydalanuvchilar BLOKLANGAN.
 *
 * Ishlatish:
 *   @UseGuards(JwtAuthGuard, SuperadminGuard)
 *   yoki
 *   @SuperadminOnly() — decorator bilan
 */

import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { UserRole } from '../../users/entities/user.entity.js';

@Injectable()
export class SuperadminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException('Autentifikatsiya talab qilinadi');
    }

    if (user.role !== UserRole.SUPERADMIN) {
      throw new ForbiddenException(
        'Bu amal faqat Superadmin uchun ruxsat etilgan',
      );
    }

    return true;
  }
}
