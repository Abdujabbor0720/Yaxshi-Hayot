/**
 * ============================================================================
 * APP CONFIG SERVICE — TWA Markaziy Konfiguratsiya
 * ============================================================================
 *
 * Frontend (Telegram WebApp) uchun markaziy konfiguratsiya endpointi.
 * Mini App ochilganda birinchi so'rov shu yerga keladi.
 *
 * Qaytariladi:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  • maintenance — texnik xizmat holati                          │
 * │  • version — API va app versiyasi                               │
 * │  • features — feature flag'lar                                  │
 * │  • support — aloqa ma'lumotlari                                 │
 * │  • languages — qo'llab-quvvatlanadigan tillar                  │
 * │  • constants — narxlar, limitlar, timeout'lar                   │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { I18nService } from '../common/i18n/i18n.service.js';
import type { SupportedLang } from '../common/i18n/i18n.service.js';

/** App Config javob strukturasi */
export interface AppConfigResponse {
  /** Texnik xizmat holati */
  maintenance: {
    enabled: boolean;
    message?: string;
    estimatedEndTime?: string;
  };

  /** Versiya ma'lumotlari */
  version: {
    api: string;
    minClientVersion: string;
    currentClientVersion: string;
  };

  /** Feature flag'lar — frontend funksionallikni yoqish/o'chirish */
  features: {
    onlinePayment: boolean;
    favorites: boolean;
    ratings: boolean;
    comments: boolean;
    deepLinks: boolean;
    referralProgram: boolean;
    promoSystem: boolean;
    imageUpload: boolean;
    multiLanguage: boolean;
  };

  /** Aloqa va qo'llab-quvvatlash */
  support: {
    telegramBot: string;
    telegramChannel: string;
    email: string;
    website: string;
    phoneNumber: string;
  };

  /** Qo'llab-quvvatlanadigan tillar */
  languages: Array<{ code: string; name: string }>;

  /** Doimiy konstantalar — frontend kalkulyatsiyalar uchun */
  constants: {
    maxImagesPerStadium: number;
    maxAvatarSizeMb: number;
    maxImageSizeMb: number;
    bookingAdvanceDays: number;
    minBookingHours: number;
    maxBookingHours: number;
    ratingMin: number;
    ratingMax: number;
    commentMinLength: number;
    commentMaxLength: number;
    searchMinLength: number;
    passwordMinLength: number;
  };

  /** TWA — Telegram WebApp maxsus sozlamalar */
  twa: {
    /** TWA qo'llab-quvvatlanadimi */
    enabled: boolean;
    /** Bot username */
    botUsername: string;
    /** WebApp URL */
    webappUrl: string;
    /** CDN URL */
    cdnUrl: string;
    /** Haptic feedback yoqilganmi */
    hapticEnabled: boolean;
    /** Back button yoqilganmi */
    backButtonEnabled: boolean;
    /** MainButton mavzusi */
    mainButtonTheme: 'default' | 'primary';
  };
}

@Injectable()
export class AppConfigService {
  private readonly logger = new Logger(AppConfigService.name);

  /** Cached config — 60 soniya */
  private cachedConfig: AppConfigResponse | null = null;
  private cacheTimestamp = 0;
  private readonly CACHE_TTL_MS = 60_000; // 60 soniya

  constructor(
    private readonly configService: ConfigService,
    private readonly i18nService: I18nService,
  ) {}

  /**
   * App konfiguratsiyasini olish — keshlanadi.
   *
   * @param lang — foydalanuvchi tili (maintenance message tarjimasi uchun)
   */
  getConfig(lang?: SupportedLang): AppConfigResponse {
    const now = Date.now();

    // Cache yangilanishi kerak?
    if (!this.cachedConfig || now - this.cacheTimestamp > this.CACHE_TTL_MS) {
      this.cachedConfig = this.buildConfig(lang);
      this.cacheTimestamp = now;
    }

    // Maintenance message tilga moslash (har doim)
    if (this.cachedConfig.maintenance.enabled && lang) {
      this.cachedConfig.maintenance.message =
        this.i18nService.t('common.maintenance', lang) ||
        this.cachedConfig.maintenance.message;
    }

    return this.cachedConfig;
  }

  /**
   * Konfiguratsiyani yaratish.
   */
  private buildConfig(_lang?: SupportedLang): AppConfigResponse {
    const isProd = this.configService.get<string>('app.env') === 'production';
    const botUsername = process.env.TELEGRAM_BOT_USERNAME || 'YaxshiHayotBot';
    const webappUrl =
      process.env.TELEGRAM_WEBAPP_URL || 'https://yaxshihayot.uz';
    const cdnUrl =
      process.env.BUNNY_CDN_URL || 'https://yaxshihayot-cdn.b-cdn.net';

    return {
      maintenance: {
        enabled: process.env.MAINTENANCE_MODE === 'true',
        message: process.env.MAINTENANCE_MESSAGE || undefined,
        estimatedEndTime: process.env.MAINTENANCE_END_TIME || undefined,
      },

      version: {
        api: '2.0.0',
        minClientVersion: process.env.MIN_CLIENT_VERSION || '1.0.0',
        currentClientVersion: process.env.CURRENT_CLIENT_VERSION || '2.0.0',
      },

      features: {
        onlinePayment: process.env.FEATURE_ONLINE_PAYMENT !== 'false',
        favorites: true,
        ratings: true,
        comments: true,
        deepLinks: true,
        referralProgram: process.env.FEATURE_REFERRAL === 'true',
        promoSystem: process.env.FEATURE_PROMO === 'true',
        imageUpload: true,
        multiLanguage: true,
      },

      support: {
        telegramBot: `https://t.me/${botUsername}`,
        telegramChannel:
          process.env.SUPPORT_TELEGRAM_CHANNEL || 'https://t.me/yaxshihayot',
        email:
          process.env.SUPPORT_EMAIL || 'abdujabborsharobiddinov5@gmail.com',
        website: webappUrl,
        phoneNumber: process.env.SUPPORT_PHONE || '+998901234567',
      },

      languages: this.i18nService.getAvailableLanguages(),

      constants: {
        maxImagesPerStadium: 20,
        maxAvatarSizeMb: 5,
        maxImageSizeMb: 10,
        bookingAdvanceDays: 30,
        minBookingHours: 1,
        maxBookingHours: 12,
        ratingMin: 1,
        ratingMax: 5,
        commentMinLength: 3,
        commentMaxLength: 500,
        searchMinLength: 2,
        passwordMinLength: 8,
      },

      twa: {
        enabled: true,
        botUsername,
        webappUrl,
        cdnUrl,
        hapticEnabled: true,
        backButtonEnabled: true,
        mainButtonTheme: isProd ? 'primary' : 'default',
      },
    };
  }
}
