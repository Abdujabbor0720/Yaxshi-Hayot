/**
 * ============================================================================
 * TELEGRAM CONTROLLER — Deep Linking & Share Links
 * ============================================================================
 *
 * Telegram Mini App bilan integratsiya endpointlari:
 *
 * - POST /telegram/deep-link/resolve  → start_param parse qilish
 * - POST /telegram/share-link         → Share link yaratish
 *
 * Bu endpointlar global prefix (api/v1) bilan ishlaydi.
 * Webhook endpoint → TelegramWebhookController (alohida, prefix'siz)
 */

import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { DeepLinkService } from './deep-link.service.js';
import { DeepLinkDto, GenerateShareLinkDto } from './dto/index.js';
import { Auth } from '../common/decorators/index.js';

@ApiTags('Telegram - Deep Link & Share')
@Controller('telegram')
export class TelegramController {
  constructor(private readonly deepLinkService: DeepLinkService) {}

  // ================================================================
  // DEEP LINK RESOLVE
  // ================================================================

  @Post('deep-link/resolve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Deep link resolve qilish',
    description:
      'Telegram Mini App dan kelgan start_param ni parse va resolve qiladi. ' +
      'Frontend navigatsiya uchun target URL va data qaytaradi.',
  })
  @ApiResponse({
    status: 200,
    description: 'Deep link muvaffaqiyatli resolve qilindi',
    schema: {
      example: {
        type: 'stadium',
        target: '/stadiums/uuid',
        data: {
          stadiumId: 'uuid',
          name: 'Navruz Stadium',
          pricePerHour: 50000,
          averageRating: 4.5,
          city: 'Toshkent',
        },
        valid: true,
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Yaroqsiz deep link (valid=false)' })
  async resolveDeepLink(@Body() dto: DeepLinkDto) {
    return this.deepLinkService.resolve(dto.startParam);
  }

  // ================================================================
  // SHARE LINK GENERATE
  // ================================================================

  @Post('share-link')
  @Auth()
  @ApiBearerAuth('access-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Share link yaratish',
    description:
      'Stadion yoki bron uchun Telegram deep link URL yaratadi. ' +
      "Foydalanuvchi bu linkni do'stlariga yuborishi mumkin.",
  })
  @ApiResponse({
    status: 200,
    description: 'Share link yaratildi',
    schema: {
      example: {
        url: 'https://t.me/YaxshiHayotBot?startapp=stadium_uuid',
      },
    },
  })
  generateShareLink(@Body() dto: GenerateShareLinkDto) {
    const url = this.deepLinkService.generateShareLink(dto.type, {
      stadiumId: dto.stadiumId,
      date: dto.date,
    });

    return { url };
  }
}
