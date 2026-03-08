/**
 * ============================================================================
 * TELEGRAM WEB APP — InitData HMAC-SHA256 Validatsiya
 * ============================================================================
 *
 * Telegram Mini App (WebApp) orqali autentifikatsiya.
 *
 * Algoritm (Telegram rasmiy hujjatlariga asoslangan):
 * 1. Frontend: window.Telegram.WebApp.initData string yuboradi
 * 2. Backend: initData ni parse qiladi
 * 3. data_check_string yaratiladi (hash maydonisiz, alifbo tartibida, \n bilan)
 * 4. secret_key = HMAC-SHA256("WebAppData", BOT_TOKEN)
 * 5. hash = HMAC-SHA256(secret_key, data_check_string)
 * 6. Hisoblangan hash === initData ichidagi hash → VALID
 *
 * Redis kesh: 15 daqiqa — takroriy so'rovlarda crypto qayta hisoblanmaydi.
 *
 * Xavfsizlik:
 * - BOT_TOKEN HECH QACHON frontendga yuborilmaydi
 * - auth_date 24 soatdan oshgan bo'lsa, rad etiladi (Telegram spec)
 * - crypto.timingSafeEqual() — timing attack himoyasi
 * - Barcha muvaffaqiyatsiz urinishlar Pino structured log'ga yoziladi
 * - Redis orqali session keshlanadi
 *
 * @see https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */

import {
  Injectable,
  Inject,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { createHmac, timingSafeEqual } from 'crypto';

/** Telegram WebApp.initData ichidagi user obyekti */
export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  photo_url?: string;
  allows_write_to_pm?: boolean;
}

/** Validatsiya natijasi */
export interface TelegramValidationResult {
  /** Telegram foydalanuvchi ma'lumotlari */
  user: TelegramUser;
  /** Autentifikatsiya vaqti (UNIX timestamp) */
  authDate: number;
  /** InitData hash (HMAC-SHA256) */
  hash: string;
  /** Qo'shimcha query_id (inline bot uchun) */
  queryId?: string;
}

/** Redis kesh kaliti prefiksi */
const CACHE_PREFIX = 'tg_auth:';
/** Kesh TTL: 15 daqiqa (millisekundlarda) */
const CACHE_TTL_MS = 900_000;
/**
 * InitData amal qilish muddati (soniya).
 *
 * Production: 5 daqiqa (300s) — qat'iy replay attack himoyasi.
 * WebApp initData real-time yaratiladi — 5 daqiqa ichida sync bo'lishi shart.
 *
 * Development: 24 soat (86400s) — test qulayligi uchun.
 */
const MAX_AUTH_AGE_SECONDS =
  (process.env.APP_ENV || 'development') === 'production'
    ? 300 // Production: 5 daqiqa — replay attack window minimallashtirilgan
    : 86_400; // Development: 24 soat — test uchun

/**
 * InitData validatsiya muvaffaqiyatsizligi sabablari.
 * Pino structured log uchun enum.
 */
enum AuthFailReason {
  NO_BOT_TOKEN = 'no_bot_token',
  EMPTY_INIT_DATA = 'empty_init_data',
  NO_HASH = 'no_hash',
  NO_AUTH_DATE = 'no_auth_date',
  EXPIRED = 'expired',
  HASH_MISMATCH = 'hash_mismatch',
  NO_USER = 'no_user',
  INVALID_USER_JSON = 'invalid_user_json',
  INVALID_USER_ID = 'invalid_user_id',
}

@Injectable()
export class TelegramAuthService {
  private readonly logger = new Logger(TelegramAuthService.name);
  private readonly botToken: string;

  constructor(
    private readonly configService: ConfigService,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) {
    this.botToken = this.configService.get<string>('TELEGRAM_BOT_TOKEN') || '';
    if (!this.botToken) {
      this.logger.warn(
        '⚠️ TELEGRAM_BOT_TOKEN .env da topilmadi! Telegram auth ishlamaydi.',
      );
    }
  }

  /**
   * Telegram WebApp initData ni validatsiya qilish.
   *
   * @param initData — window.Telegram.WebApp.initData (URL-encoded string)
   * @returns TelegramValidationResult — foydalanuvchi ma'lumotlari
   * @throws UnauthorizedException — initData yaroqsiz, muddati tugagan yoki hash mos kelmasa
   */
  async validateInitData(initData: string): Promise<TelegramValidationResult> {
    if (!this.botToken) {
      this.auditLog(AuthFailReason.NO_BOT_TOKEN, { initDataLength: 0 });
      throw new UnauthorizedException('Telegram bot konfiguratsiya qilinmagan');
    }

    if (!initData || typeof initData !== 'string') {
      this.auditLog(AuthFailReason.EMPTY_INIT_DATA, {
        type: typeof initData,
        length: initData?.length ?? 0,
      });
      throw new UnauthorizedException("initData bo'sh yoki yaroqsiz");
    }

    // ── 1. Redis keshni tekshirish ──────────────────────────────
    const cacheKey = `${CACHE_PREFIX}${this.hashForCache(initData)}`;
    const cached =
      await this.cacheManager.get<TelegramValidationResult>(cacheKey);
    if (cached) {
      this.logger.debug(
        `✅ Telegram auth keshdan olindi (tgId=${cached.user.id})`,
      );
      return cached;
    }

    // ── 2. InitData ni parse qilish ─────────────────────────────
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');

    if (!hash) {
      this.auditLog(AuthFailReason.NO_HASH, {
        initDataLength: initData.length,
        params: Array.from(params.keys()),
      });
      throw new UnauthorizedException('initData da hash topilmadi');
    }

    // ── 3. auth_date tekshiruvi (24 soat expiration) ────────────
    const authDateStr = params.get('auth_date');
    if (!authDateStr) {
      this.auditLog(AuthFailReason.NO_AUTH_DATE, {
        initDataLength: initData.length,
        hashPrefix: hash.slice(0, 8),
      });
      throw new UnauthorizedException('initData da auth_date topilmadi');
    }

    const authDate = parseInt(authDateStr, 10);
    const now = Math.floor(Date.now() / 1000);
    const age = now - authDate;

    if (age > MAX_AUTH_AGE_SECONDS) {
      this.auditLog(AuthFailReason.EXPIRED, {
        authDate,
        age,
        maxAge: MAX_AUTH_AGE_SECONDS,
        hashPrefix: hash.slice(0, 8),
      });
      throw new UnauthorizedException(
        `initData muddati tugagan (${age}s > ${MAX_AUTH_AGE_SECONDS}s)`,
      );
    }

    // Kelajakdan kelgan auth_date ni ham rad etish
    if (age < -60) {
      this.auditLog(AuthFailReason.EXPIRED, {
        authDate,
        age,
        note: 'future_auth_date',
        hashPrefix: hash.slice(0, 8),
      });
      throw new UnauthorizedException('initData auth_date kelajakdan');
    }

    // ── 4. data_check_string yaratish ───────────────────────────
    // hash maydonini olib tashlash, qolganlarini alifbo tartibida \n bilan birlashtirish
    params.delete('hash');

    const dataCheckString = Array.from(params.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}=${value}`)
      .join('\n');

    // ── 5. HMAC-SHA256 hisoblash ────────────────────────────────
    // secret_key = HMAC-SHA256("WebAppData", BOT_TOKEN)
    const secretKey = createHmac('sha256', 'WebAppData')
      .update(this.botToken)
      .digest();

    // calculated_hash = HMAC-SHA256(secret_key, data_check_string)
    const calculatedHash = createHmac('sha256', secretKey)
      .update(dataCheckString)
      .digest('hex');

    // ── 6. Hash solishtirish — crypto.timingSafeEqual() ─────────
    // Timing attack himoyasi: hash uzunligi har doim 64 hex char (SHA-256)
    const hashBuffer = Buffer.from(hash, 'hex');
    const calcBuffer = Buffer.from(calculatedHash, 'hex');

    if (
      hashBuffer.length !== calcBuffer.length ||
      !timingSafeEqual(hashBuffer, calcBuffer)
    ) {
      this.auditLog(AuthFailReason.HASH_MISMATCH, {
        authDate,
        calculatedPrefix: calculatedHash.slice(0, 16),
        receivedPrefix: hash.slice(0, 16),
        dataCheckStringLength: dataCheckString.length,
      });
      throw new UnauthorizedException('initData imzosi yaroqsiz');
    }

    // ── 7. User ma'lumotlarini parse qilish ─────────────────────
    const userStr = params.get('user');
    if (!userStr) {
      this.auditLog(AuthFailReason.NO_USER, {
        authDate,
        hashPrefix: hash.slice(0, 8),
      });
      throw new UnauthorizedException('initData da user topilmadi');
    }

    let user: TelegramUser;
    try {
      user = JSON.parse(userStr);
    } catch {
      this.auditLog(AuthFailReason.INVALID_USER_JSON, {
        authDate,
        userStrLength: userStr.length,
        userStrPrefix: userStr.slice(0, 50),
      });
      throw new UnauthorizedException('initData dagi user JSON yaroqsiz');
    }

    if (!user.id || typeof user.id !== 'number') {
      this.auditLog(AuthFailReason.INVALID_USER_ID, {
        authDate,
        userId: user.id,
        userIdType: typeof user.id,
      });
      throw new UnauthorizedException(
        "Telegram user.id topilmadi yoki noto'g'ri",
      );
    }

    // ── 8. Natija va kesh ───────────────────────────────────────
    const result: TelegramValidationResult = {
      user,
      authDate,
      hash,
      queryId: params.get('query_id') || undefined,
    };

    // Redis'ga kesh qilish — 15 daqiqa
    await this.cacheManager.set(cacheKey, result, CACHE_TTL_MS);

    this.logger.log(
      `✅ Telegram auth tasdiqlandi: ${user.first_name} (ID: ${user.id})`,
    );

    return result;
  }

  // ================================================================
  // STRUCTURED AUDIT LOGGING — InitData muvaffaqiyatsizliklari
  // ================================================================

  /**
   * InitData validatsiya muvaffaqiyatsizligini structured log yozish.
   *
   * Bu log'lar bot attack'larni aniqlash uchun ishlatiladi:
   * - Qaytarilgan hash'lar (replay attack)
   * - Noto'g'ri hash'lar (brute-force/forgery)
   * - Muddati o'tgan initData (session hijack urinishi)
   *
   * JSON format Pino/ELK/Grafana Loki bilan integratsiya uchun tayyor.
   */
  private auditLog(
    reason: AuthFailReason,
    metadata: Record<string, unknown>,
  ): void {
    const entry = {
      event: 'telegram_auth_failure',
      reason,
      timestamp: new Date().toISOString(),
      ...metadata,
    };

    // NestJS Logger — structured JSON sifatida
    this.logger.warn(`🚨 AUTH FAILURE: ${JSON.stringify(entry)}`);
  }

  /**
   * initData string uchun qisqa hash (Redis kesh kaliti sifatida).
   * To'liq initData ni kesh kaliti sifatida ishlatmaslik uchun.
   */
  private hashForCache(initData: string): string {
    return createHmac('sha256', 'cache-key')
      .update(initData)
      .digest('hex')
      .slice(0, 32);
  }
}
