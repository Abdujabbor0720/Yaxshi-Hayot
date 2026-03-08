/**
 * ============================================================================
 * DEEP LINKING SERVICE — Telegram start_param Resolver
 * ============================================================================
 *
 * Telegram Mini App'da deep link qo'llab-quvvatlash.
 *
 * Oqim:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. Foydalanuvchi: t.me/YaxshiHayotBot?startapp=stadium_<id>   │
 * │  2. Telegram: Mini App ochiladi, start_param = "stadium_<id>"  │
 * │  3. Frontend: POST /api/v1/telegram/deep-link { startParam }   │
 * │  4. Backend: startParam ni parse → stadion mavjudligini tekshir │
 * │  5. Response: { type, target, data } → Frontend navigation     │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Qo'llab-quvvatlanadigan formatlar:
 *   stadium_<uuid>         → Stadion sahifasi
 *   book_<uuid>_<date>     → Stadion bron sahifasi (sana bilan)
 *   promo_<code>           → Aksiya/kampaniya sahifasi
 *   ref_<telegramId>       → Referal link (kelajakda)
 */

import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import {
  DL_STADIUM_PREFIX,
  DL_BOOK_PREFIX,
  DL_PROMO_PREFIX,
  DL_REFERRAL_PREFIX,
} from './constants.js';

/** Deep link natija turi */
export type DeepLinkType =
  | 'stadium'
  | 'booking'
  | 'promo'
  | 'referral'
  | 'unknown';

/** Deep link resolve natijasi */
export interface DeepLinkResult {
  /** Link turi */
  type: DeepLinkType;
  /** Frontend navigation target (route) */
  target: string;
  /** Qo'shimcha ma'lumotlar */
  data: Record<string, unknown>;
  /** Link yaroqli yoki yo'q */
  valid: boolean;
  /** Xatolik xabari (agar valid=false) */
  message?: string;
}

@Injectable()
export class DeepLinkService {
  private readonly logger = new Logger(DeepLinkService.name);

  constructor(
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
  ) {}

  /**
   * start_param ni parse va resolve qilish.
   *
   * @param startParam — Telegram WebApp.initDataUnsafe.start_param
   * @returns DeepLinkResult — frontend uchun navigation ma'lumotlari
   */
  async resolve(startParam: string): Promise<DeepLinkResult> {
    if (!startParam || typeof startParam !== 'string') {
      return {
        type: 'unknown',
        target: '/',
        data: {},
        valid: false,
        message: "start_param bo'sh yoki yaroqsiz",
      };
    }

    const param = startParam.trim();

    // ── Stadium deep link: stadium_<uuid> ───────────────────────
    if (param.startsWith(DL_STADIUM_PREFIX)) {
      return this.resolveStadium(param.slice(DL_STADIUM_PREFIX.length));
    }

    // ── Booking deep link: book_<stadiumId>_<date> ──────────────
    if (param.startsWith(DL_BOOK_PREFIX)) {
      return this.resolveBooking(param.slice(DL_BOOK_PREFIX.length));
    }

    // ── Promo deep link: promo_<code> ───────────────────────────
    if (param.startsWith(DL_PROMO_PREFIX)) {
      return this.resolvePromo(param.slice(DL_PROMO_PREFIX.length));
    }

    // ── Referral deep link: ref_<telegramId> ────────────────────
    if (param.startsWith(DL_REFERRAL_PREFIX)) {
      return this.resolveReferral(param.slice(DL_REFERRAL_PREFIX.length));
    }

    this.logger.warn(`⚠️ Noma'lum deep link: "${param}"`);
    return {
      type: 'unknown',
      target: '/',
      data: { rawParam: param },
      valid: false,
      message: `Noma'lum deep link format: "${param}"`,
    };
  }

  // ================================================================
  // STADIUM RESOLVER
  // ================================================================

  private async resolveStadium(stadiumId: string): Promise<DeepLinkResult> {
    if (!this.isValidUuid(stadiumId)) {
      return {
        type: 'stadium',
        target: '/',
        data: { stadiumId },
        valid: false,
        message: 'Yaroqsiz stadion ID formati',
      };
    }

    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId, isActive: true },
      select: ['id', 'name', 'pricePerHour', 'averageRating', 'city'],
    });

    if (!stadium) {
      return {
        type: 'stadium',
        target: '/',
        data: { stadiumId },
        valid: false,
        message: 'Stadion topilmadi yoki faol emas',
      };
    }

    this.logger.log(
      `🔗 Deep link: stadium → ${stadium.name} (${stadiumId.slice(0, 8)}...)`,
    );

    return {
      type: 'stadium',
      target: `/stadiums/${stadiumId}`,
      data: {
        stadiumId: stadium.id,
        name: stadium.name,
        pricePerHour: stadium.pricePerHour,
        averageRating: stadium.averageRating,
        city: stadium.city,
      },
      valid: true,
    };
  }

  // ================================================================
  // BOOKING RESOLVER
  // ================================================================

  private async resolveBooking(raw: string): Promise<DeepLinkResult> {
    // Format: <stadiumId>_<YYYY-MM-DD>
    const lastUnderscore = raw.lastIndexOf('_');
    if (lastUnderscore === -1) {
      // Faqat stadiumId — sanasiz
      return this.resolveStadiumBooking(raw, undefined);
    }

    const stadiumId = raw.slice(0, lastUnderscore);
    const dateStr = raw.slice(lastUnderscore + 1);

    return this.resolveStadiumBooking(stadiumId, dateStr);
  }

  private async resolveStadiumBooking(
    stadiumId: string,
    dateStr: string | undefined,
  ): Promise<DeepLinkResult> {
    if (!this.isValidUuid(stadiumId)) {
      return {
        type: 'booking',
        target: '/',
        data: { stadiumId },
        valid: false,
        message: 'Yaroqsiz stadion ID formati',
      };
    }

    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId, isActive: true },
      select: ['id', 'name'],
    });

    if (!stadium) {
      return {
        type: 'booking',
        target: '/',
        data: { stadiumId },
        valid: false,
        message: 'Stadion topilmadi yoki faol emas',
      };
    }

    // Sana validatsiyasi
    let date: string | undefined;
    if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const parsed = new Date(dateStr + 'T00:00:00');
      if (!isNaN(parsed.getTime())) {
        date = dateStr;
      }
    }

    this.logger.log(
      `🔗 Deep link: booking → ${stadium.name} (${date || "sana yo'q"})`,
    );

    return {
      type: 'booking',
      target: `/stadiums/${stadiumId}/book${date ? `?date=${date}` : ''}`,
      data: {
        stadiumId: stadium.id,
        name: stadium.name,
        date: date || null,
      },
      valid: true,
    };
  }

  // ================================================================
  // PROMO RESOLVER
  // ================================================================

  private resolvePromo(promoCode: string): DeepLinkResult {
    if (!promoCode || promoCode.length < 3 || promoCode.length > 32) {
      return {
        type: 'promo',
        target: '/',
        data: { promoCode },
        valid: false,
        message: 'Yaroqsiz promo kod',
      };
    }

    this.logger.log(`🔗 Deep link: promo → ${promoCode}`);

    // Promo validatsiyasi kelajakda qo'shiladi (PromoModule)
    return {
      type: 'promo',
      target: `/promo/${promoCode}`,
      data: { promoCode },
      valid: true,
    };
  }

  // ================================================================
  // REFERRAL RESOLVER
  // ================================================================

  private resolveReferral(referralId: string): DeepLinkResult {
    if (!referralId || !/^\d{5,15}$/.test(referralId)) {
      return {
        type: 'referral',
        target: '/',
        data: { referralId },
        valid: false,
        message: 'Yaroqsiz referal ID',
      };
    }

    this.logger.log(`🔗 Deep link: referral → tgId=${referralId}`);

    return {
      type: 'referral',
      target: '/',
      data: { referralTelegramId: referralId },
      valid: true,
    };
  }

  // ================================================================
  // UTILITY
  // ================================================================

  /**
   * Share link generatsiya — stadion uchun deep link yaratish.
   * Frontend yoki admin panelda ishlatiladi.
   *
   * @param type — 'stadium' | 'booking'
   * @param params — { stadiumId, date? }
   * @returns Telegram deep link URL
   */
  generateShareLink(
    type: 'stadium' | 'booking',
    params: { stadiumId: string; date?: string },
  ): string {
    const botUsername = this.getBotUsername();

    let startParam: string;
    if (type === 'stadium') {
      startParam = `${DL_STADIUM_PREFIX}${params.stadiumId}`;
    } else {
      startParam = params.date
        ? `${DL_BOOK_PREFIX}${params.stadiumId}_${params.date}`
        : `${DL_BOOK_PREFIX}${params.stadiumId}`;
    }

    return `https://t.me/${botUsername}?startapp=${startParam}`;
  }

  private getBotUsername(): string {
    // .env dan TELEGRAM_BOT_USERNAME olinadi, fallback
    return process.env.TELEGRAM_BOT_USERNAME || 'YaxshiHayotBot';
  }

  private isValidUuid(str: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      str,
    );
  }
}
