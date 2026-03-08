/**
 * ============================================================================
 * ADMIN AUTH DECORATORS — Admin panel uchun composite dekoratorlar
 * ============================================================================
 *
 * @AdminAuth() — AdminJwtGuard + AdminRolesGuard + Swagger
 * @AdminRoles() — Admin rollarini belgilash
 * @SuperadminAuth() — Faqat ROLE_SUPERADMIN
 * @ManagerAuth() — ROLE_MANAGER + OwnershipGuard
 * @CurrentAdmin() — request.user dan Admin entity olish
 * ADMIN_ROLES_KEY — Reflector metadata kaliti
 */

import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
} from '@nestjs/swagger';
import { AdminRole } from '../entities/admin.entity.js';
import { AdminJwtGuard } from '../guards/admin-jwt.guard.js';
import { AdminRolesGuard } from '../guards/admin-roles.guard.js';
import { OwnershipGuard } from '../guards/ownership.guard.js';
import { IpWhitelistGuard } from '../../common/guards/ip-whitelist.guard.js';

// ================================================================
// METADATA KEY
// ================================================================

/** Admin rollar metadata kaliti */
export const ADMIN_ROLES_KEY = 'admin_roles';

// ================================================================
// ROLE DECORATOR
// ================================================================

/**
 * Admin rollarini belgilash dekoratori.
 * AdminRolesGuard bilan birgalikda ishlaydi.
 *
 * @example
 * @AdminRoles(AdminRole.ROLE_SUPERADMIN)
 * async createManager() { ... }
 */
export const AdminRoles = (...roles: AdminRole[]) =>
  SetMetadata(ADMIN_ROLES_KEY, roles);

// ================================================================
// COMPOSITE DECORATORS
// ================================================================

/**
 * Asosiy admin himoyasi: AdminJwtGuard + AdminRolesGuard + Swagger.
 * Barcha admin endpoint'larga qo'yilishi kerak.
 *
 * @example
 * @AdminAuth()
 * @Get('dashboard')
 * async getDashboard() { ... }
 */
export function AdminAuth() {
  return applyDecorators(
    UseGuards(AdminJwtGuard, AdminRolesGuard, IpWhitelistGuard),
    ApiBearerAuth('admin-token'),
    ApiUnauthorizedResponse({
      description: "Admin JWT token noto'g'ri yoki muddati o'tgan",
    }),
    ApiForbiddenResponse({
      description: 'Admin roli yetarli emas / IP ruxsat etilmagan',
    }),
  );
}

/**
 * Faqat ROLE_SUPERADMIN uchun.
 * Admin yaratish, o'chirish, tizim sozlamalari.
 *
 * @example
 * @SuperadminAuth()
 * @Post('admins')
 * async createAdmin() { ... }
 */
export function SuperadminAuth() {
  return applyDecorators(
    AdminRoles(AdminRole.ROLE_SUPERADMIN),
    UseGuards(AdminJwtGuard, AdminRolesGuard, IpWhitelistGuard),
    ApiBearerAuth('admin-token'),
    ApiUnauthorizedResponse({ description: 'Admin JWT token talab qilinadi' }),
    ApiForbiddenResponse({
      description: 'Faqat ROLE_SUPERADMIN uchun / IP ruxsat etilmagan',
    }),
  );
}

/**
 * ROLE_MANAGER + OwnershipGuard.
 * Stadion egasi faqat o'z stadionini boshqaradi.
 *
 * @example
 * @ManagerAuth()
 * @Patch('stadiums/:stadiumId')
 * async updateStadium() { ... }
 */
export function ManagerAuth() {
  return applyDecorators(
    AdminRoles(AdminRole.ROLE_SUPERADMIN, AdminRole.ROLE_MANAGER),
    UseGuards(AdminJwtGuard, AdminRolesGuard, IpWhitelistGuard, OwnershipGuard),
    ApiBearerAuth('admin-token'),
    ApiUnauthorizedResponse({ description: 'Admin JWT token talab qilinadi' }),
    ApiForbiddenResponse({
      description:
        "Bu stadionni boshqarish huquqingiz yo'q / IP ruxsat etilmagan",
    }),
  );
}

// ================================================================
// PARAM DECORATOR
// ================================================================

/**
 * request.user dan Admin entity olish.
 *
 * @example
 * @Get('profile')
 * async getProfile(@CurrentAdmin() admin: Admin) { ... }
 *
 * @Get('profile')
 * async getRole(@CurrentAdmin('role') role: AdminRole) { ... }
 */
export const CurrentAdmin = createParamDecorator(
  (data: string | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const admin = request.user;
    if (data) {
      return admin?.[data];
    }
    return admin;
  },
);
