/**
 * ============================================================================
 * IP WHITELIST GUARD — Ma'muriy IP cheklash
 * ============================================================================
 *
 * Faqat belgilangan IP-lardan kirish imkoniyati.
 * .env da ADMIN_WHITELISTED_IPS = "127.0.0.1,::1,192.168.1.0/24"
 *
 * Agar ADMIN_WHITELISTED_IPS bo'sh yoki sozlanmagan bo'lsa,
 * guard avtomatik O'TKAZIB YUBORADI (development uchun qulay).
 *
 * Production'da .env ga qo'shing:
 *   ADMIN_WHITELISTED_IPS=185.200.x.x,10.0.0.0/8
 */

import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class IpWhitelistGuard implements CanActivate {
  private readonly logger = new Logger(IpWhitelistGuard.name);
  private readonly whitelistedIps: string[];

  constructor(private readonly configService: ConfigService) {
    const ipsString = this.configService.get<string>('ADMIN_WHITELISTED_IPS') || '';
    this.whitelistedIps = ipsString
      .split(',')
      .map(ip => ip.trim())
      .filter(Boolean);

    if (this.whitelistedIps.length > 0) {
      this.logger.log(
        `🔒 IP Whitelist faol: ${this.whitelistedIps.length} ta IP ruxsat etilgan`,
      );
    } else {
      this.logger.warn(
        '⚠️ ADMIN_WHITELISTED_IPS sozlanmagan — IP cheklash O\'CHIRILGAN',
      );
    }
  }

  canActivate(context: ExecutionContext): boolean {
    // Agar whitelist bo'sh — o'tkazib yuborish (development)
    if (this.whitelistedIps.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const clientIp = this.extractIp(request);

    if (!clientIp) {
      throw new ForbiddenException('IP manzil aniqlanmadi');
    }

    // IP tekshiruvi — aniq mos yoki CIDR range
    const isAllowed = this.whitelistedIps.some(
      whitelistedIp => this.isIpMatch(clientIp, whitelistedIp),
    );

    if (!isAllowed) {
      this.logger.warn(
        `🚫 IP bloklandi: ${clientIp} — whitelisted: [${this.whitelistedIps.join(', ')}]`,
      );
      throw new ForbiddenException(
        `IP manzil (${clientIp}) ruxsat etilmagan`,
      );
    }

    return true;
  }

  /**
   * Request'dan haqiqiy IP ni olish.
   * Reverse proxy (nginx) ortida bo'lsa x-forwarded-for ishlatiladi.
   */
  private extractIp(request: any): string {
    const forwarded = request.headers?.['x-forwarded-for'];
    if (forwarded) {
      // x-forwarded-for: client, proxy1, proxy2 — birinchisi haqiqiy IP
      return String(forwarded).split(',')[0].trim();
    }

    const realIp = request.headers?.['x-real-ip'];
    if (realIp) {
      return String(realIp).trim();
    }

    return request.ip || request.connection?.remoteAddress || '';
  }

  /**
   * IP ni whitelist bilan solishtirish.
   * Qo'llab-quvvatlaydi:
   * - Aniq IP: "192.168.1.100"
   * - Wildcard: "192.168.1.*"
   * - Loopback IPv6: "::1", "::ffff:127.0.0.1"
   */
  private isIpMatch(clientIp: string, whitelistedIp: string): boolean {
    // Aniq mos kelish
    if (clientIp === whitelistedIp) return true;

    // IPv6 loopback normalize
    const normalizedClient = clientIp
      .replace('::ffff:', '')
      .replace('::1', '127.0.0.1');
    const normalizedWhitelist = whitelistedIp
      .replace('::ffff:', '')
      .replace('::1', '127.0.0.1');

    if (normalizedClient === normalizedWhitelist) return true;

    // Wildcard support: "192.168.1.*"
    if (whitelistedIp.includes('*')) {
      const pattern = whitelistedIp.replace(/\*/g, '\\d+');
      const regex = new RegExp(`^${pattern}$`);
      return regex.test(clientIp) || regex.test(normalizedClient);
    }

    // CIDR support: "10.0.0.0/8"
    if (whitelistedIp.includes('/')) {
      return this.isIpInCidr(normalizedClient, whitelistedIp);
    }

    return false;
  }

  /**
   * CIDR range tekshiruvi.
   * Masalan: 10.0.0.0/8 — 10.x.x.x barcha IP lar uchun true.
   */
  private isIpInCidr(ip: string, cidr: string): boolean {
    try {
      const [range, bits] = cidr.split('/');
      const mask = parseInt(bits, 10);
      if (isNaN(mask) || mask < 0 || mask > 32) return false;

      const ipNum = this.ipToNumber(ip);
      const rangeNum = this.ipToNumber(range);
      if (ipNum === -1 || rangeNum === -1) return false;

      const maskNum = ~((1 << (32 - mask)) - 1) >>> 0;
      return (ipNum & maskNum) === (rangeNum & maskNum);
    } catch {
      return false;
    }
  }

  /** IPv4 ni 32-bit raqamga aylantirish */
  private ipToNumber(ip: string): number {
    const parts = ip.split('.');
    if (parts.length !== 4) return -1;

    let num = 0;
    for (const part of parts) {
      const n = parseInt(part, 10);
      if (isNaN(n) || n < 0 || n > 255) return -1;
      num = (num << 8) + n;
    }
    return num >>> 0;
  }
}
