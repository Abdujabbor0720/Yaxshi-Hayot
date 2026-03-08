/**
 * ============================================================================
 * OWNERSHIP GUARD — Stadion egasi faqat o'z stadionini boshqaradi
 * ============================================================================
 *
 * ROLE_MANAGER faqat o'ziga belgilangan stadionlarga kirish huquqiga ega.
 * ROLE_SUPERADMIN — barcha stadionlarga kirishi mumkin (bypass).
 *
 * Stadion ID qayerdan olinadi:
 * 1. req.params.stadiumId — route param
 * 2. req.params.id — agar stadiumId yo'q bo'lsa
 * 3. req.body.stadiumId — body dan
 *
 * Ishlatish:
 *   @UseGuards(AdminJwtGuard, OwnershipGuard)
 *   @Patch('stadiums/:stadiumId/settings')
 *   async updateStadium() { ... }
 */

import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { AdminRole, Admin } from '../entities/admin.entity.js';

@Injectable()
export class OwnershipGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const admin: Admin = request.user;

    if (!admin) {
      throw new ForbiddenException('Admin autentifikatsiyasi talab qilinadi');
    }

    // ROLE_SUPERADMIN — barcha stadionlarga kirish
    if (admin.role === AdminRole.ROLE_SUPERADMIN) {
      return true;
    }

    // Stadion ID ni olish (route params → body)
    const stadiumId =
      request.params?.stadiumId ||
      request.params?.id ||
      request.body?.stadiumId;

    if (!stadiumId) {
      // Stadion ID topilmadi — guard SKIP (boshqa guard'lar hal qiladi)
      return true;
    }

    // ROLE_MANAGER — faqat managedStadiumIds ichidagi stadionlar
    if (!admin.canManageStadium(stadiumId)) {
      throw new ForbiddenException(
        `Sizga ${stadiumId} stadionni boshqarish huquqi berilmagan. ` +
          "Superadmin bilan bog'laning.",
      );
    }

    return true;
  }
}
