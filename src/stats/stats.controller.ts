/**
 * ============================================================================
 * STATS CONTROLLER — Superadmin Statistika va Admin Boshqaruvi
 * ============================================================================
 *
 * Himoya qatlamlari:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. JwtAuthGuard — JWT token tekshiruvi                        │
 * │  2. SuperadminGuard — role === 'superadmin' tekshiruvi         │
 * │  3. IpWhitelistGuard — ADMIN_WHITELISTED_IPS tekshiruvi        │
 * │  4. ThrottleGuard — global rate limiting                       │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Endpointlar:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  GET  /api/v1/stats/summary          — Aggregated statistika   │
 * │  GET  /api/v1/stats/admins           — Adminlar ro'yxati       │
 * │  GET  /api/v1/stats/admins/:id       — Bitta admin             │
 * │  POST /api/v1/stats/admins           — Yangi admin yaratish    │
 * │  PATCH /api/v1/stats/admins/:id      — Admin yangilash         │
 * │  PATCH /api/v1/stats/admins/:id/toggle — Admin yoqish/o'chirish│
 * └─────────────────────────────────────────────────────────────────┘
 */

import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBody,
} from '@nestjs/swagger';
import { SuperadminOnly } from '../common/decorators/index.js';
import { StatsService } from './stats.service.js';
import { AdminManagementService } from './admin-management.service.js';
import {
  StatsSummaryDto,
  CreateAdminDto,
  UpdateAdminDto,
  ToggleAdminFeatureDto,
} from './dto/index.js';
import type { StatsSummary } from './stats.service.js';

@ApiTags('Superadmin - Statistika va Admin Boshqaruvi')
@Controller('stats')
export class StatsController {
  constructor(
    private readonly statsService: StatsService,
    private readonly adminManagementService: AdminManagementService,
  ) {}

  // ================================================================
  // STATISTIKA
  // ================================================================

  @Get('summary')
  @SuperadminOnly()
  @ApiOperation({
    summary: 'Aggregated real-time statistika',
    description:
      'Barcha tizim statistikasi: foydalanuvchilar, chat, bronlar, ' +
      'stadionlar, system health, AI moderatsiya. ' +
      'L1 Cache bilan — 10s ichida takroriy so\'rovlar instant. ' +
      'FAQAT Superadmin uchun.',
  })
  @ApiResponse({
    status: 200,
    description: 'Aggregated statistika',
    type: StatsSummaryDto,
  })
  @ApiResponse({ status: 403, description: 'Faqat Superadmin / IP ruxsat etilmagan' })
  async getSummary(): Promise<StatsSummary> {
    return this.statsService.getSummary();
  }

  // ================================================================
  // ADMIN BOSHQARUVI
  // ================================================================

  @Get('admins')
  @SuperadminOnly()
  @ApiOperation({
    summary: 'Barcha adminlar ro\'yxati',
    description:
      'Admin va superadmin rolidagi barcha foydalanuvchilar. ' +
      'canBeModified=false — superadminni o\'zgartrib bo\'lmaydi.',
  })
  @ApiResponse({
    status: 200,
    description: 'Adminlar ro\'yxati',
    schema: {
      example: [
        {
          id: 'uuid',
          firstName: 'Ali',
          lastName: 'Valiyev',
          email: 'ali@example.com',
          role: 'admin',
          isActive: true,
          isSuperadmin: false,
          canBeModified: true,
        },
      ],
    },
  })
  async getAllAdmins() {
    return this.adminManagementService.getAllAdmins();
  }

  @Get('admins/:id')
  @SuperadminOnly()
  @ApiOperation({
    summary: 'Bitta admin ma\'lumotlari',
    description: 'Admin haqida to\'liq ma\'lumot (parol yashirilgan)',
  })
  @ApiParam({ name: 'id', description: 'Admin UUID' })
  @ApiResponse({ status: 200, description: 'Admin ma\'lumotlari' })
  @ApiResponse({ status: 404, description: 'Admin topilmadi' })
  async getAdminById(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminManagementService.getAdminById(id);
  }

  @Post('admins')
  @SuperadminOnly()
  @ApiOperation({
    summary: 'Yangi admin yaratish',
    description:
      'Superadmin yangi admin qo\'shadi. ' +
      'Email avtomatik tasdiqlangan holda yaratiladi. ' +
      'Admin roli beriladi (superadmin EMAS).',
  })
  @ApiBody({ type: CreateAdminDto })
  @ApiResponse({
    status: 201,
    description: 'Admin muvaffaqiyatli yaratildi',
    schema: {
      example: {
        message: 'Admin muvaffaqiyatli yaratildi',
        admin: {
          id: 'uuid',
          firstName: 'Ali',
          lastName: 'Valiyev',
          email: 'ali@example.com',
          role: 'admin',
          isActive: true,
        },
      },
    },
  })
  @ApiResponse({ status: 409, description: 'Email allaqachon mavjud' })
  async createAdmin(@Body() createAdminDto: CreateAdminDto) {
    return this.adminManagementService.createAdmin(createAdminDto);
  }

  @Patch('admins/:id')
  @SuperadminOnly()
  @ApiOperation({
    summary: 'Admin ma\'lumotlarini yangilash',
    description:
      'Ism, familiya, telefon va faollik holatini yangilash. ' +
      'Superadmin faollik holatini o\'zgartirib bo\'lmaydi.',
  })
  @ApiParam({ name: 'id', description: 'Admin UUID' })
  @ApiBody({ type: UpdateAdminDto })
  @ApiResponse({ status: 200, description: 'Admin yangilandi' })
  @ApiResponse({ status: 403, description: 'Superadmin o\'zgartirilmaydi' })
  @ApiResponse({ status: 404, description: 'Admin topilmadi' })
  async updateAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateAdminDto: UpdateAdminDto,
  ) {
    return this.adminManagementService.updateAdmin(id, updateAdminDto);
  }

  @Patch('admins/:id/toggle')
  @SuperadminOnly()
  @ApiOperation({
    summary: 'Admin huquqini yoqish / o\'chirish',
    description:
      'isAdminEnabled=true → admin huquqi YOQILADI (role=admin). ' +
      'isAdminEnabled=false → admin huquqi O\'CHIRILADI (role=user). ' +
      'Foydalanuvchi HECH QACHON o\'chirilMAYDI — faqat roli o\'zgaradi. ' +
      'Superadmin huquqini o\'zgartirib BO\'LMAYDI.',
  })
  @ApiParam({ name: 'id', description: 'Foydalanuvchi UUID' })
  @ApiBody({ type: ToggleAdminFeatureDto })
  @ApiResponse({
    status: 200,
    description: 'Admin holati o\'zgartirildi',
    schema: {
      example: {
        message: 'ali@example.com admin huquqi O\'CHIRILDI (foydalanuvchi sifatida qoldi)',
        user: {
          id: 'uuid',
          email: 'ali@example.com',
          role: 'user',
          isActive: true,
          previousRole: 'admin',
        },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Superadmin o\'zgartirilmaydi' })
  async toggleAdminFeature(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ToggleAdminFeatureDto,
  ) {
    return this.adminManagementService.toggleAdminFeature(id, dto);
  }
}
