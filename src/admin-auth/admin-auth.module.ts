/**
 * ============================================================================
 * ADMIN AUTH MODULE — Dual-Authentication System
 * ============================================================================
 *
 * User auth (Telegram WebApp + JWT) dan TO'LIQ ALOHIDA.
 *
 * Tarkibi:
 * - Admin entity (admins jadvali) — bcrypt password
 * - AdminJwtStrategy ("admin-jwt") — alohida ADMIN_JWT_SECRET
 * - AdminJwtGuard — faqat admin tokenlarni qabul qiladi
 * - AdminRolesGuard — ROLE_SUPERADMIN / ROLE_MANAGER
 * - OwnershipGuard — stadion egasi faqat o'z stadionini
 * - AdminAuthService — login, register, CRUD
 * - AdminMonitoringService — real-time stats, MV, Redis cache
 * - AdminAuthController — auth endpointlari
 * - AdminMonitoringController — monitoring endpointlari
 *
 * Eksportlar:
 * - AdminJwtGuard, AdminRolesGuard, OwnershipGuard
 * - AdminAuthService, AdminMonitoringService
 * → Boshqa modullar admin himoyasini ishlatishi uchun
 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Admin } from './entities/admin.entity.js';
import { AdminJwtStrategy } from './strategies/admin-jwt.strategy.js';
import { AdminAuthService } from './admin-auth.service.js';
import { AdminAuthController } from './admin-auth.controller.js';
import { AdminMonitoringService } from './admin-monitoring.service.js';
import { AdminMonitoringController } from './admin-monitoring.controller.js';
import { AdminJwtGuard } from './guards/admin-jwt.guard.js';
import { AdminRolesGuard } from './guards/admin-roles.guard.js';
import { OwnershipGuard } from './guards/ownership.guard.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Admin]),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({}),
  ],
  controllers: [AdminAuthController, AdminMonitoringController],
  providers: [
    AdminJwtStrategy,
    AdminAuthService,
    AdminMonitoringService,
    AdminJwtGuard,
    AdminRolesGuard,
    OwnershipGuard,
  ],
  exports: [
    AdminJwtGuard,
    AdminRolesGuard,
    OwnershipGuard,
    AdminAuthService,
    AdminMonitoringService,
  ],
})
export class AdminAuthModule {}
