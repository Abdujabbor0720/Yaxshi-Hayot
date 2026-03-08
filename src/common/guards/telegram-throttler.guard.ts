/**
 * ============================================================================
 * TELEGRAM THROTTLER GUARD — Telegram ID Asosida Tezlik Cheklash
 * ============================================================================
 *
 * Standart ThrottlerGuard IP bo'yicha ishlaydi.
 * Bu guard Telegram WebApp foydalanuvchilarni Telegram ID bo'yicha chegaralaydi.
 *
 * Tracker key aniqlash tartibi:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. JWT payload → sub (userId) — autentifikatsiya qilingan     │
 * │  2. X-Forwarded-For header → real IP (proxy orqasida)          │
 * │  3. req.ip → fallback IP                                       │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Bu orqali bitta foydalanuvchi turli IP'lardan kelsa ham
 * umumiy limitga tushadi (token-based tracking).
 */

import { Injectable, ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

@Injectable()
export class TelegramThrottlerGuard extends ThrottlerGuard {
  /**
   * Tracker key — foydalanuvchi identifikatori.
   *
   * JWT mavjud bo'lsa → userId (Telegram ID asosida yaratilgan)
   * JWT yo'q → IP address
   */
  // eslint-disable-next-line @typescript-eslint/require-await
  protected async getTracker(req: Record<string, any>): Promise<string> {
    // 1. JWT payload dan userId olish (auth interceptor tomonidan qo'yiladi)
    const user = req.user;
    if (user?.sub || user?.id) {
      return `user:${user.sub || user.id}`;
    }

    // 2. X-Forwarded-For — reverse proxy orqasida real IP
    const forwarded = req.headers?.['x-forwarded-for'];
    if (forwarded) {
      const realIp = Array.isArray(forwarded)
        ? forwarded[0]
        : forwarded.split(',')[0].trim();
      return `ip:${realIp}`;
    }

    // 3. Fallback — req.ip
    return `ip:${req.ip || 'unknown'}`;
  }

  /**
   * Webhook endpointlari throttle qilinmasligi kerak.
   * Telegram server'lari o'z tezligida yuboradi — chegaralash zararli.
   */
  // eslint-disable-next-line @typescript-eslint/require-await
  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const url: string = request.url || '';

    // Telegram webhook — skip
    if (url.startsWith('/webhook/telegram')) return true;

    // Prometheus metrics — skip
    if (url === '/metrics') return true;

    return false;
  }
}
