/**
 * ============================================================================
 * ANALYSIS CONTROLLER — Admin Tahlil API
 * ============================================================================
 *
 * Endpointlar:
 * ┌──────────────────────────────────────────────────────────────────────────────┐
 * │  POST   /api/v1/admin/analysis/start          — Tahlil boshlash (Redlock)  │
 * │  POST   /api/v1/admin/analysis/:id/finish     — Tahlil tugadi + distribute │
 * │  POST   /api/v1/admin/analysis/:id/cancel     — Tahlilni bekor qilish      │
 * │  GET    /api/v1/admin/analysis/sessions        — Sessiyalar ro'yxati        │
 * │  GET    /api/v1/admin/analysis/sessions/:id    — Bitta sessiya              │
 * │  GET    /api/v1/admin/analysis/lock-status     — Lock holati                │
 * │  GET    /api/v1/admin/analysis/my-assignments  — Mening assignment'larim    │
 * │  POST   /api/v1/admin/analysis/assignments/:id/start-review  — Ko'rib chiqish │
 * │  POST   /api/v1/admin/analysis/assignments/:id/resolve       — Yakunlash      │
 * └──────────────────────────────────────────────────────────────────────────────┘
 *
 * Ruxsatlar: Faqat ADMIN va SUPERADMIN.
 */

import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { AnalysisService } from './analysis.service.js';
import {
  StartAnalysisDto,
  GetAnalysisSessionsDto,
  GetAssignmentsDto,
  ResolveAssignmentDto,
} from './dto/index.js';
import { Auth, CurrentUser, Roles } from '../common/decorators/index.js';
import { RolesGuard } from '../common/guards/index.js';
import { User, UserRole } from '../users/entities/user.entity.js';

@ApiTags('Admin - Chat Tahlil (Analysis)')
@Controller('admin/analysis')
@ApiBearerAuth('access-token')
@Auth()
@UseGuards(RolesGuard)
export class AnalysisController {
  constructor(private readonly analysisService: AnalysisService) {}

  // ================================================================
  // TAHLIL SESSIYASI
  // ================================================================

  @Post('start')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Tahlil sessiyasini boshlash (Redlock)',
    description:
      'Faqat BITTA admin bir vaqtda tahlil qilishi mumkin. ' +
      'Boshqa admin so\'rasa: "Admin [Name] hozirda tahlil o\'tkazmoqda". ' +
      'Standard chatlar Gemini 2.0 Flash bilan skanerlanadi (SECRET excluded). ' +
      'Real-time progress WebSocket orqali.',
  })
  @ApiResponse({
    status: 201,
    description: 'Tahlil boshlandi',
    schema: {
      example: {
        message: 'Tahlil boshlandi',
        session: {
          id: 'uuid',
          adminId: 'uuid',
          status: 'running',
          totalChats: 200,
          scannedChats: 0,
        },
      },
    },
  })
  @ApiResponse({ status: 409, description: 'Boshqa admin tahlil qilayapti' })
  async startAnalysis(
    @Body() dto: StartAnalysisDto,
    @CurrentUser() admin: User,
  ) {
    const adminName = `${admin.firstName} ${admin.lastName}`.trim() || admin.username;

    const session = await this.analysisService.startAnalysis(
      admin.id,
      adminName,
      dto.totalChats,
    );

    return {
      message: 'Tahlil boshlandi. Real-time progress WebSocket orqali.',
      session,
    };
  }

  @Post(':id/finish')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: '"Tahlil tugadi" — Fair Distribution boshlash',
    description:
      'Admin skanerlash yakunlanganidan keyin "Tahlil tugadi" tugmasini bosadi. ' +
      'Shubhali chatlar online adminlarga teng taqsimlanadi (BullMQ). ' +
      'total_suspicious / online_admins = har admin\'ga N chat. ' +
      '1 chat = 1 admin, DUBLIKAT YO\'Q.',
  })
  @ApiParam({ name: 'id', description: 'Analysis session UUID' })
  @ApiResponse({
    status: 200,
    description: 'Taqsimlash boshlandi',
    schema: {
      example: {
        message: 'Shubhali chatlar adminlarga taqsimlandi',
        distributed: 15,
        onlineAdmins: 3,
      },
    },
  })
  @ApiResponse({ status: 404, description: 'Sessiya topilmadi' })
  @ApiResponse({ status: 400, description: 'Noto\'g\'ri holat' })
  async finishAnalysis(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: User,
  ) {
    const result = await this.analysisService.finishAnalysis(id, admin.id);

    return {
      message: 'Shubhali chatlar adminlarga taqsimlandi',
      distributed: result.distributed,
      onlineAdmins: result.onlineAdmins,
    };
  }

  @Post(':id/cancel')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Tahlilni bekor qilish',
    description: 'Faqat tahlilni boshlagan admin bekor qila oladi.',
  })
  @ApiParam({ name: 'id', description: 'Analysis session UUID' })
  @ApiResponse({ status: 200, description: 'Bekor qilindi' })
  async cancelAnalysis(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: User,
  ) {
    await this.analysisService.cancelAnalysis(id, admin.id);
    return { message: 'Tahlil bekor qilindi' };
  }

  // ================================================================
  // SESSIYA RO'YXATI
  // ================================================================

  @Get('sessions')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Tahlil sessiyalari ro\'yxati',
    description: 'Keyset pagination bilan. Status bo\'yicha filtrlash.',
  })
  async getSessions(@Query() query: GetAnalysisSessionsDto) {
    return this.analysisService.getSessions({
      status: query.status,
      cursor: query.cursor,
      limit: query.limit,
    });
  }

  @Get('sessions/:id')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Bitta tahlil sessiyasi',
    description: 'Batafsil ma\'lumot — admin, progress, natijalar.',
  })
  @ApiParam({ name: 'id', description: 'Session UUID' })
  async getSessionById(@Param('id', ParseUUIDPipe) id: string) {
    return this.analysisService.getSessionById(id);
  }

  @Get('lock-status')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Lock holati — kim tahlil qilmoqda',
    description: 'Redis lock holati va admin ma\'lumotlari.',
  })
  @ApiResponse({
    status: 200,
    description: 'Lock holati',
    schema: {
      example: {
        locked: true,
        adminName: 'Alisher Navoiy',
        lockedAt: '2026-02-26T12:00:00.000Z',
      },
    },
  })
  async getLockStatus() {
    return this.analysisService.getLockStatus();
  }

  // ================================================================
  // ASSIGNMENT'LAR
  // ================================================================

  @Get('my-assignments')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Mening assignment\'larim',
    description: 'Sizga tayinlangan shubhali chatlar ro\'yxati. Keyset pagination.',
  })
  async getMyAssignments(
    @Query() query: GetAssignmentsDto,
    @CurrentUser() admin: User,
  ) {
    return this.analysisService.getMyAssignments(admin.id, {
      status: query.status,
      cursor: query.cursor,
      limit: query.limit,
    });
  }

  @Post('assignments/:id/start-review')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Assignment ko\'rib chiqishni boshlash',
    description: 'Status: QUEUED → IN_REVIEW. Faqat sizga tayinlangan assignment\'lar.',
  })
  @ApiParam({ name: 'id', description: 'Assignment UUID' })
  async startReview(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: User,
  ) {
    const assignment = await this.analysisService.startReview(id, admin.id);
    return { message: 'Ko\'rib chiqish boshlandi', assignment };
  }

  @Post('assignments/:id/resolve')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Assignment yakunlash',
    description: 'Status: IN_REVIEW / QUEUED → RESOLVED. Ixtiyoriy admin izoh.',
  })
  @ApiParam({ name: 'id', description: 'Assignment UUID' })
  @ApiResponse({
    status: 200,
    description: 'Assignment yakunlandi',
  })
  async resolveAssignment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveAssignmentDto,
    @CurrentUser() admin: User,
  ) {
    const assignment = await this.analysisService.resolveAssignment(
      id,
      admin.id,
      dto.adminNote,
    );
    return { message: 'Assignment yakunlandi', assignment };
  }
}
