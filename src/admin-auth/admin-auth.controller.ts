/**
 * ============================================================================
 * ADMIN AUTH CONTROLLER — Admin panel autentifikatsiya endpointlari
 * ============================================================================
 *
 * Endpointlar:
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │  POST   /api/v1/admin/auth/login       — Admin login (username+password)│
 * │  POST   /api/v1/admin/auth/register    — Yangi admin (Superadmin only)  │
 * │  GET    /api/v1/admin/auth/profile     — Joriy admin profili            │
 * │  GET    /api/v1/admin/auth/admins      — Barcha adminlar (Superadmin)   │
 * │  PATCH  /api/v1/admin/auth/admins/:id  — Admin yangilash (Superadmin)   │
 * │  DELETE /api/v1/admin/auth/admins/:id  — Admin deaktivatsiya            │
 * └──────────────────────────────────────────────────────────────────────────┘
 *
 * Himoya: AdminJwtGuard (ADMIN_JWT_SECRET), AdminRolesGuard, IpWhitelistGuard
 */

import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Req,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiParam,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AdminAuthService } from './admin-auth.service.js';
import {
  AdminLoginDto,
  AdminRegisterDto,
  AdminUpdateDto,
} from './dto/index.js';
import { AdminAuth, SuperadminAuth, CurrentAdmin } from './decorators/index.js';
import { Admin } from './entities/admin.entity.js';

/**
 * Admin Auth Controller.
 * Login endpoint: qattiq rate-limit (5/10s, 10/60s) — brute force himoyasi.
 * Boshqa endpointlar: AdminJwtGuard + AdminRolesGuard + IpWhitelistGuard.
 */
@ApiTags('Admin Auth — Login/Password Autentifikatsiya')
@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly adminAuthService: AdminAuthService) {}

  // ================================================================
  // LOGIN — Ochiq (guard yo'q)
  // ================================================================

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    short: { ttl: 10_000, limit: 3 },
    medium: { ttl: 60_000, limit: 5 },
  })
  @ApiOperation({
    summary: 'Admin login',
    description:
      'Username va parol orqali admin panelga kirish. ' +
      'Muvaffaqiyatli logindan keyin Admin JWT token qaytariladi. ' +
      'Bu token User JWT dan ALOHIDA — alohida secret bilan imzolangan.\n\n' +
      '**Xavfsizlik:**\n' +
      '- 5 muvaffaqiyatsiz urinish → 15 daqiqa lockout\n' +
      '- bcrypt timing-safe parol tekshiruvi\n' +
      '- IP audit trail',
  })
  @ApiBody({ type: AdminLoginDto })
  @ApiResponse({
    status: 200,
    description: 'Login muvaffaqiyatli',
    schema: {
      example: {
        admin: {
          id: 'uuid',
          username: 'admin',
          displayName: 'Ali Valiyev',
          role: 'ROLE_SUPERADMIN',
          managedStadiumIds: [],
          lastLoginAt: '2026-03-06T10:00:00.000Z',
        },
        accessToken: 'eyJhbGciOiJIUzI1NiIs...',
        tokenType: 'Bearer',
        expiresIn: '8h',
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: "Noto'g'ri username/parol yoki account qulflangan",
  })
  async login(@Body() dto: AdminLoginDto, @Req() req: Request) {
    const ipAddress = (req.headers['x-forwarded-for'] as string) || req.ip;
    return this.adminAuthService.login(dto, ipAddress);
  }

  // ================================================================
  // REGISTER — Faqat Superadmin
  // ================================================================

  @Post('register')
  @SuperadminAuth()
  @ApiOperation({
    summary: 'Yangi admin yaratish (faqat Superadmin)',
    description:
      'ROLE_SUPERADMIN yangi ROLE_MANAGER yaratishi mumkin. ' +
      'managedStadiumIds orqali qaysi stadionlarni boshqara olishini belgilash.',
  })
  @ApiBody({ type: AdminRegisterDto })
  @ApiResponse({ status: 201, description: 'Admin muvaffaqiyatli yaratildi' })
  @ApiResponse({ status: 403, description: 'Faqat ROLE_SUPERADMIN' })
  @ApiResponse({ status: 409, description: 'Username allaqachon band' })
  async register(@Body() dto: AdminRegisterDto, @CurrentAdmin() admin: Admin) {
    return this.adminAuthService.register(dto, admin);
  }

  // ================================================================
  // PROFILE
  // ================================================================

  @Get('profile')
  @AdminAuth()
  @ApiOperation({
    summary: 'Joriy admin profili',
    description: "Admin JWT token asosida profil ma'lumotlarini qaytaradi.",
  })
  @ApiResponse({ status: 200, description: 'Admin profili' })
  @ApiResponse({ status: 401, description: 'JWT token yaroqsiz' })
  getProfile(@CurrentAdmin() admin: Admin) {
    return this.adminAuthService.getProfile(admin);
  }

  // ================================================================
  // ADMIN BOSHQARUVI — Superadmin
  // ================================================================

  @Get('admins')
  @SuperadminAuth()
  @ApiOperation({
    summary: "Barcha adminlar ro'yxati",
    description: "Faqat ROLE_SUPERADMIN ko'rishi mumkin.",
  })
  @ApiResponse({ status: 200, description: "Adminlar ro'yxati" })
  async getAllAdmins() {
    return this.adminAuthService.getAllAdmins();
  }

  @Patch('admins/:id')
  @SuperadminAuth()
  @ApiOperation({
    summary: "Admin ma'lumotlarini yangilash",
    description:
      'Ism, parol, rol, stadion belgilash. Superadminni boshqa superadmin yangilay olmaydi.',
  })
  @ApiParam({ name: 'id', description: 'Admin UUID' })
  @ApiBody({ type: AdminUpdateDto })
  @ApiResponse({ status: 200, description: 'Admin yangilandi' })
  @ApiResponse({ status: 404, description: 'Admin topilmadi' })
  async updateAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminUpdateDto,
    @CurrentAdmin() admin: Admin,
  ) {
    return this.adminAuthService.updateAdmin(id, dto, admin);
  }

  @Delete('admins/:id')
  @SuperadminAuth()
  @ApiOperation({
    summary: 'Admin deaktivatsiya (soft delete)',
    description:
      "Admin hisobini nofaol qilish. Superadminni deaktivatsiya qilib bo'lmaydi.",
  })
  @ApiParam({ name: 'id', description: 'Admin UUID' })
  @ApiResponse({ status: 200, description: 'Admin deaktivatsiya qilindi' })
  @ApiResponse({
    status: 403,
    description: "Superadminni deaktivatsiya qilib bo'lmaydi",
  })
  async deactivateAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAdmin() admin: Admin,
  ) {
    return this.adminAuthService.deactivateAdmin(id, admin);
  }
}
