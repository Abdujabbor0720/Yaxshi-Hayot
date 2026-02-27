import { SetMetadata } from '@nestjs/common';
import { UserRole } from '../../users/entities/user.entity.js';

/** Ruxsat etilgan rollar uchun metadata kaliti */
export const ROLES_KEY = 'roles';

/**
 * Endpointga ruxsat etilgan rollarni belgilash dekoratori.
 * Masalan: @Roles(UserRole.ADMIN, UserRole.SUPERADMIN)
 */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
