import {
  Controller,
  Get,
  Patch,
  Delete,
  Param,
  Body,
  ParseUUIDPipe,
  Req,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBody,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { SettingsService } from './settings.service.js';
import { UpdateSettingsDto } from './dto/index.js';
import { Auth, CurrentUser } from '../common/decorators/index.js';
import { User } from '../users/entities/user.entity.js';

@ApiTags('Settings - Sozlamalar')
@ApiBearerAuth('access-token')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  // ================================================================
  // SOZLAMALAR
  // ================================================================

  @Get()
  @Auth()
  @ApiOperation({
    summary: 'Joriy sozlamalarni olish',
    description:
      "Foydalanuvchining til, tema va bildirishnoma sozlamalari. Mavjud bo'lmasa default yaratiladi.",
  })
  @ApiResponse({
    status: 200,
    description: 'Sozlamalar',
    schema: {
      example: {
        id: 'uuid',
        userId: 'uuid',
        language: 'uz',
        theme: 'system',
        notifications: {
          pushEnabled: true,
          emailEnabled: true,
          bookingUpdates: true,
          stadiumActivity: true,
          promotions: false,
          chatMessages: true,
        },
      },
    },
  })
  async getSettings(@CurrentUser() user: User) {
    return this.settingsService.getSettings(user.id);
  }

  @Patch()
  @Auth()
  @ApiOperation({
    summary: 'Sozlamalarni yangilash',
    description:
      'Til, tema va/yoki bildirishnoma sozlamalarini qisman yangilash.',
  })
  @ApiBody({ type: UpdateSettingsDto })
  @ApiResponse({ status: 200, description: 'Sozlamalar yangilandi' })
  async updateSettings(
    @CurrentUser() user: User,
    @Body() dto: UpdateSettingsDto,
  ) {
    return this.settingsService.updateSettings(user.id, dto);
  }

  // ================================================================
  // FAOL SESSIYALAR (QURILMALAR)
  // ================================================================

  @Get('sessions')
  @Auth()
  @ApiOperation({
    summary: "Faol sessiyalar ro'yxati",
    description:
      'Foydalanuvchining barcha faol qurilmalari/sessiyalari. Telegram/WhatsApp uslubida.',
  })
  @ApiResponse({
    status: 200,
    description: 'Faol sessiyalar',
    schema: {
      example: [
        {
          id: 'uuid',
          deviceName: 'Chrome / Windows 11',
          deviceType: 'web',
          ipAddress: '192.168.1.100',
          lastActiveAt: '2026-02-27T10:00:00.000Z',
          createdAt: '2026-02-20T08:00:00.000Z',
        },
      ],
    },
  })
  async getActiveSessions(@CurrentUser() user: User) {
    return this.settingsService.getActiveSessions(user.id);
  }

  @Delete('sessions/:sessionId')
  @Auth()
  @ApiOperation({
    summary: 'Sessiyani tugatish (qurilmadan chiqish)',
    description:
      'Muayyan qurilmani logout qilish. JWT darhol blacklist ga tushadi.',
  })
  @ApiParam({ name: 'sessionId', description: 'Sessiya UUID' })
  @ApiResponse({ status: 200, description: 'Sessiya tugatildi' })
  @ApiResponse({ status: 404, description: 'Sessiya topilmadi' })
  async terminateSession(
    @CurrentUser() user: User,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    await this.settingsService.terminateSession(user.id, sessionId);
    return { message: 'Sessiya muvaffaqiyatli tugatildi' };
  }

  @Delete('sessions')
  @Auth()
  @ApiOperation({
    summary: 'Barcha sessiyalarni tugatish (barcha qurilmalardan chiqish)',
    description:
      'Joriy sessiyadan tashqari barcha qurilmalarni logout qilish. Barcha JWT lar blacklist ga tushadi.',
  })
  @ApiResponse({
    status: 200,
    description: 'Barcha sessiyalar tugatildi',
    schema: {
      example: { terminated: 3, message: 'Barcha sessiyalar tugatildi' },
    },
  })
  async terminateAllSessions(@CurrentUser() user: User, @Req() req: any) {
    // Joriy tokenni extract qilish
    const authHeader = req.headers?.authorization;
    const currentToken = authHeader?.replace('Bearer ', '');
    const currentHash = currentToken
      ? this.settingsService.hashToken(currentToken)
      : undefined;

    const result = await this.settingsService.terminateAllSessions(
      user.id,
      currentHash,
    );

    return {
      ...result,
      message: 'Barcha sessiyalar tugatildi (joriy sessiyadan tashqari)',
    };
  }
}
