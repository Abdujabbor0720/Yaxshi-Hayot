/**
 * ============================================================================
 * ADMIN MONITORING CONTROLLER — Real-time tizim monitoring
 * ============================================================================
 *
 * Endpointlar:
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │  GET  /admin/monitoring/realtime     — TWA users, top stadiums, system  │
 * │  GET  /admin/monitoring/top-stadiums — Top N stadionlar (MV)            │
 * │  GET  /admin/monitoring/trends       — Bron tendensiyasi (MV)          │
 * │  GET  /admin/monitoring/revenue      — Daromad xulosasi (MV + Redis)   │
 * │  POST /admin/monitoring/refresh-mv   — MV qo'lda yangilash             │
 * └──────────────────────────────────────────────────────────────────────────┘
 *
 * Barcha endpointlar AdminAuth() bilan himoyalangan.
 * MV refresh faqat Superadmin.
 */

import {
  Controller,
  Get,
  Post,
  Query,
  ParseIntPipe,
  DefaultValuePipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiQuery } from '@nestjs/swagger';
import { AdminMonitoringService } from './admin-monitoring.service.js';
import { AdminAuth, SuperadminAuth } from './decorators/index.js';

@ApiTags('Admin Monitoring — Real-time Statistika')
@Controller('admin/monitoring')
export class AdminMonitoringController {
  constructor(private readonly monitoringService: AdminMonitoringService) {}

  @Get('realtime')
  @AdminAuth()
  @ApiOperation({
    summary: 'Real-time monitoring',
    description:
      "TWA foydalanuvchilar soni, eng ko'p ko'rilayotgan stadionlar va tizim yuklamasi. " +
      "Redis counter'lar + Materialized View kesh (15 daqiqa).",
  })
  @ApiResponse({ status: 200, description: 'Real-time statistika' })
  async getRealtimeStats() {
    return this.monitoringService.getRealtimeStats();
  }

  @Get('top-stadiums')
  @AdminAuth()
  @ApiOperation({
    summary: "Eng ko'p bron qilingan stadionlar",
    description:
      'Materialized View asosida — 15 daqiqa interval bilan yangilanadi.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: 'Natijalar soni (default: 10)',
  })
  @ApiResponse({ status: 200, description: 'Top stadionlar' })
  async getTopStadiums(
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
  ) {
    return this.monitoringService.getTopStadiums(limit);
  }

  @Get('trends')
  @AdminAuth()
  @ApiOperation({
    summary: 'Bron tendensiyasi (kunlik)',
    description: 'Oxirgi N kun uchun kunlik bron va daromad tendensiyasi.',
  })
  @ApiQuery({
    name: 'days',
    required: false,
    type: Number,
    description: 'Kunlar soni (default: 30)',
  })
  @ApiResponse({ status: 200, description: 'Kunlik bron tendensiyasi' })
  async getBookingTrends(
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number,
  ) {
    return this.monitoringService.getBookingTrends(days);
  }

  @Get('revenue')
  @AdminAuth()
  @ApiOperation({
    summary: 'Daromad xulosasi',
    description:
      'Bugungi, haftalik, oylik va yillik daromad. MV + Redis 15min cache.',
  })
  @ApiResponse({ status: 200, description: 'Daromad xulosasi' })
  async getRevenueSummary() {
    return this.monitoringService.getRevenueSummary();
  }

  @Post('refresh-mv')
  @SuperadminAuth()
  @ApiOperation({
    summary: "Materialized Views qo'lda yangilash",
    description: 'Faqat ROLE_SUPERADMIN. MV va Redis keshni tozalash.',
  })
  @ApiResponse({ status: 200, description: 'MV yangilandi' })
  async refreshMaterializedViews() {
    return this.monitoringService.manualRefresh();
  }
}
