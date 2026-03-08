/**
 * ============================================================================
 * ADMIN ROLES GUARD — ROLE_SUPERADMIN / ROLE_MANAGER himoyasi
 * ============================================================================
 *
 * User RolesGuard (UserRole enum) dan ALOHIDA.
 * AdminRole enum bilan ishlaydi — @AdminRoles() dekoratori bilan.
 *
 * Ishlatish:
 *   @UseGuards(AdminJwtGuard, AdminRolesGuard)
 *   @AdminRoles(AdminRole.ROLE_SUPERADMIN)
 *   async myMethod() { ... }
 */

import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminRole } from '../entities/admin.entity.js';
import { ADMIN_ROLES_KEY } from '../decorators/index.js';

@Injectable()
export class AdminRolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<AdminRole[]>(
      ADMIN_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Agar rol talab qilinmasa — ruxsat (faqat AdminJwtGuard yetarli)
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest();
    if (!user || !user.role) {
      throw new ForbiddenException('Admin autentifikatsiyasi talab qilinadi');
    }

    // ROLE_SUPERADMIN har doim ruxsat oladi
    if (user.role === AdminRole.ROLE_SUPERADMIN) {
      return true;
    }

    const hasRole = requiredRoles.includes(user.role);
    if (!hasRole) {
      throw new ForbiddenException(
        `Bu amal uchun ${requiredRoles.join(' yoki ')} roli talab qilinadi. ` +
          `Sizning rolingiz: ${user.role}`,
      );
    }

    return true;
  }
}
