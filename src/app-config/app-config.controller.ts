/**
 * ============================================================================
 * APP CONFIG CONTROLLER — TWA Markaziy Konfiguratsiya Endpointi
 * ============================================================================
 *
 * GET /api/v1/app-config
 *   → Telegram WebApp uchun markaziy sozlamalar, feature flags, support info
 *
 * GET /api/v1/app-config/translations/:lang
 *   → Berilgan til uchun barcha tarjimalarni olish (frontend bulk load)
 *
 * Har ikkala endpoint ham public — JWT shart emas.
 */

import { Controller, Get, Param, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { AppConfigService } from './app-config.service.js';
import { I18nService } from '../common/i18n/i18n.service.js';
import type { SupportedLang } from '../common/i18n/i18n.service.js';
import { SkipThrottle } from '@nestjs/throttler';

@ApiTags('App Config - TWA Sozlamalari')
@Controller('app-config')
@SkipThrottle()
export class AppConfigController {
  constructor(
    private readonly appConfigService: AppConfigService,
    private readonly i18nService: I18nService,
  ) {}

  /**
   * TWA markaziy konfiguratsiya — Mini App ochilganda birinchi chaqiriladi.
   *
   * Frontend bu endpointdan oladi:
   * - maintenance mode
   * - feature flags (qaysi funksionallik yoqilgan)
   * - support info
   * - app versiya
   * - TWA sozlamalari (haptic, back button, themes)
   * - konstantalar (limitlar, narxlar)
   */
  @Get()
  @ApiOperation({
    summary: 'TWA markaziy konfiguratsiya',
    description:
      'Telegram WebApp uchun markaziy sozlamalar. ' +
      'Maintenance mode, feature flags, support info, konstantalar.',
  })
  getConfig(@Req() req: any) {
    return this.appConfigService.getConfig(req.lang);
  }

  /**
   * Berilgan til uchun barcha tarjimalarni olish.
   *
   * Frontend bir marta chaqirib, barcha tarjimalarni localStorage'ga saqlaydi.
   * Keyingi so'rovlarda tarjimalar frontendda ishlatiladi.
   */
  @Get('translations/:lang')
  @ApiOperation({
    summary: 'Til tarjimalarini olish',
    description:
      "Berilgan til uchun barcha tarjimalar lug'ati. " +
      "Frontend localStorage'ga saqlash uchun.",
  })
  @ApiParam({
    name: 'lang',
    description: 'Til kodi: uz, ru, en',
    enum: ['uz', 'ru', 'en'],
  })
  getTranslations(@Param('lang') lang: string) {
    return {
      language: lang,
      translations: this.i18nService.getDictionary(lang as SupportedLang),
    };
  }
}
