/**
 * ============================================================================
 * MODERATION CONTROLLER — Admin Moderatsiya API
 * ============================================================================
 *
 * Endpointlar:
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │  GET    /api/v1/admin/moderation         — Loglar ro'yxati (paginated) │
 * │  GET    /api/v1/admin/moderation/stats   — Statistika                  │
 * │  GET    /api/v1/admin/moderation/:id     — Bitta log                   │
 * │  POST   /api/v1/admin/moderation/:id/approve      — Tasdiqlash        │
 * │  POST   /api/v1/admin/moderation/:id/edit-approve  — Tahrirlash+Tasdiq│
 * │  POST   /api/v1/admin/moderation/:id/reject        — Rad etish        │
 * └──────────────────────────────────────────────────────────────────────────┘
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
import { ModerationService } from './moderation.service.js';
import {
  GetModerationLogsDto,
  ApproveModerationDto,
  EditApproveModerationDto,
  RejectModerationDto,
  DeepAuditDto,
} from './dto/index.js';
import { Auth, CurrentUser, Roles } from '../common/decorators/index.js';
import { RolesGuard } from '../common/guards/index.js';
import { User, UserRole } from '../users/entities/user.entity.js';

@ApiTags('Admin - AI Moderatsiya')
@Controller('admin/moderation')
@ApiBearerAuth('access-token')
@Auth()
@UseGuards(RolesGuard)
export class ModerationController {
  constructor(private readonly moderationService: ModerationService) {}

  // ================================================================
  // RO'YXAT VA STATISTIKA
  // ================================================================

  @Get()
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Moderatsiya loglarini olish',
    description:
      "AI tomonidan flag qilingan xabarlar ro'yxati. " +
      "Status bo'yicha filtrlash va keyset pagination bilan.",
  })
  @ApiResponse({
    status: 200,
    description: 'Moderatsiya loglari',
    schema: {
      example: {
        data: [
          {
            id: 'uuid',
            messageId: 'uuid',
            roomId: 'uuid',
            senderId: 'uuid',
            originalText: 'xabar matni',
            category: 'insult',
            confidenceScore: 0.92,
            aiReason: 'Shaxsga qaratilgan haqorat aniqlandi',
            aiSuggestedWarning: "Iltimos, hurmat bilan munosabatda bo'ling",
            status: 'pending',
            createdAt: '2026-02-25T12:00:00.000Z',
          },
        ],
        hasMore: true,
        nextCursor: '2026-02-25T11:59:00.000Z',
      },
    },
  })
  async getLogs(@Query() query: GetModerationLogsDto) {
    return this.moderationService.getLogs({
      status: query.status,
      cursor: query.cursor,
      limit: query.limit,
    });
  }

  @Get('stats')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Moderatsiya statistikasi',
    description:
      'Umumiy, kutilayotgan, tasdiqlangan, rad etilgan sonlari. ' +
      "Kategoriya bo'yicha taqsimot. BullMQ queue holati.",
  })
  @ApiResponse({
    status: 200,
    description: 'Statistika',
    schema: {
      example: {
        total: 150,
        pending: 12,
        approved: 100,
        edited: 20,
        rejected: 18,
        byCategory: { insult: 45, profanity: 30, threat: 10 },
        queueInfo: { waiting: 3, active: 1, delayed: 0 },
      },
    },
  })
  async getStats() {
    return this.moderationService.getStats();
  }

  // ================================================================
  // CIRCUIT BREAKER STATUS — Gemini API salomatligi
  // ================================================================

  @Get('circuit-breaker')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Gemini API Circuit Breaker holati',
    description:
      'Gemini API salomatligi va Circuit Breaker statistikasi. ' +
      'CLOSED = normal, OPEN = API pastga tushgan, HALF_OPEN = test rejimi.',
  })
  @ApiResponse({
    status: 200,
    description: 'Circuit Breaker holati',
    schema: {
      example: {
        state: 'CLOSED',
        failures: 0,
        successes: 5,
        lastFailureTime: null,
        lastSuccessTime: '2026-02-25T12:00:00.000Z',
        totalRequests: 150,
        totalFailures: 2,
        totalCircuitOpens: 0,
      },
    },
  })
  getCircuitBreakerStatus() {
    return this.moderationService.getCircuitBreakerStatus();
  }

  @Get(':id')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: "Bitta moderatsiya log'ini olish",
    description: "Batafsil ma'lumot — AI tahlili, admin qarori va h.k.",
  })
  @ApiParam({ name: 'id', description: 'Moderatsiya log UUID' })
  @ApiResponse({ status: 200, description: "Moderatsiya log ma'lumotlari" })
  @ApiResponse({ status: 404, description: 'Log topilmadi' })
  async getLogById(@Param('id', ParseUUIDPipe) id: string) {
    return this.moderationService.getLogById(id);
  }

  // ================================================================
  // ADMIN HARAKATLARI
  // ================================================================

  @Post(':id/approve')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Moderatsiyani tasdiqlash (Approve)',
    description:
      'AI yozgan ogohlantirishni foydalanuvchiga WebSocket orqali yuboradi. ' +
      'Status: PENDING → APPROVED.',
  })
  @ApiParam({ name: 'id', description: 'Moderatsiya log UUID' })
  @ApiResponse({
    status: 200,
    description: 'Tasdiqlandi — ogohlantirish yuborildi',
  })
  @ApiResponse({ status: 400, description: "Allaqachon ko'rib chiqilgan" })
  @ApiResponse({ status: 404, description: 'Log topilmadi' })
  async approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveModerationDto,
    @CurrentUser() admin: User,
  ) {
    const result = await this.moderationService.approve(
      id,
      admin.id,
      dto.adminNote,
    );

    return {
      message:
        'Moderatsiya tasdiqlandi. Foydalanuvchiga ogohlantirish yuborildi.',
      moderation: result,
    };
  }

  @Post(':id/edit-approve')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Tahrirlash va tasdiqlash (Edit & Approve)',
    description:
      'Admin AI ogohlantirishini tahrirlaydi va tahrirlangan matnni foydalanuvchiga yuboradi. ' +
      'Status: PENDING → EDITED.',
  })
  @ApiParam({ name: 'id', description: 'Moderatsiya log UUID' })
  @ApiResponse({
    status: 200,
    description: 'Tahrirlandi va tasdiqlandi',
  })
  @ApiResponse({
    status: 400,
    description: "Validatsiya xatoligi yoki allaqachon ko'rib chiqilgan",
  })
  @ApiResponse({ status: 404, description: 'Log topilmadi' })
  async editAndApprove(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EditApproveModerationDto,
    @CurrentUser() admin: User,
  ) {
    const result = await this.moderationService.editAndApprove(
      id,
      admin.id,
      dto.editedWarning,
      dto.adminNote,
    );

    return {
      message:
        'Moderatsiya tahrirlandi va tasdiqlandi. Tahrirlangan ogohlantirish yuborildi.',
      moderation: result,
    };
  }

  @Post(':id/reject')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Moderatsiyani rad etish (Reject)',
    description:
      'Ogohlantirishni bekor qiladi (false positive). ' +
      'Foydalanuvchiga hech narsa yuborilMAYDI. ' +
      'Status: PENDING → REJECTED.',
  })
  @ApiParam({ name: 'id', description: 'Moderatsiya log UUID' })
  @ApiResponse({
    status: 200,
    description: 'Rad etildi — ogohlantirish yuborilmadi',
  })
  @ApiResponse({ status: 400, description: "Allaqachon ko'rib chiqilgan" })
  @ApiResponse({ status: 404, description: 'Log topilmadi' })
  async reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectModerationDto,
    @CurrentUser() admin: User,
  ) {
    const result = await this.moderationService.reject(
      id,
      admin.id,
      dto.adminNote,
    );

    return {
      message:
        'Moderatsiya rad etildi. Foydalanuvchiga ogohlantirish yuborilmadi.',
      moderation: result,
    };
  }

  // ================================================================
  // TIER 2: DEEP AUDIT — gemini-1.5-pro chuqur tahlil
  // ================================================================

  @Post(':id/deep-audit')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Chuqur AI tahlil (TIER 2: gemini-1.5-pro)',
    description:
      "Admin so'rovi bo'yicha xabarni gemini-1.5-pro bilan chuqur tahlil qilish. " +
      'Kontekst, niyat, sub-text, xavf darajasi, tavsiyalar — batafsil natija. ' +
      'Faqat zarur hollarda ishlating (qimmatroq model).',
  })
  @ApiParam({ name: 'id', description: 'Moderatsiya log UUID' })
  @ApiResponse({
    status: 200,
    description: 'Chuqur tahlil natijasi',
    schema: {
      example: {
        moderation: { id: 'uuid', originalText: '...', status: 'pending' },
        audit: {
          flagged: true,
          category: 'insult',
          confidence: 0.95,
          detailedAnalysis: 'Xabar shaxsga qaratilgan haqorat...',
          severityLevel: 'high',
          recommendations: [
            'Foydalanuvchiga ogohlantirish',
            "Takroriy bo'lsa — bloklash",
          ],
          contextAnalysis:
            'Xabar boshqa foydalanuvchiga javob sifatida yozilgan...',
          suggestedWarning: "Iltimos, hurmat bilan munosabatda bo'ling.",
          modelUsed: 'gemini-1.5-pro',
        },
      },
    },
  })
  @ApiResponse({ status: 404, description: 'Log topilmadi' })
  async deepAudit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DeepAuditDto,
  ) {
    return this.moderationService.deepAudit(id, dto.context);
  }
}
