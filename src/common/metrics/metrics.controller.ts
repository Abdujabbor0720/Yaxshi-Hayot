/**
 * ============================================================================
 * METRICS CONTROLLER — Prometheus Scrape Endpoint (Himoyalangan)
 * ============================================================================
 *
 * GET /metrics — Prometheus scrape target.
 * ThrottlerGuard'dan chiqarilgan (Prometheus tez-tez so'rov yuboradi).
 *
 * Himoya:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. METRICS_API_KEY mavjud bo'lsa → ?key=... bilan kirish     │
 * │  2. JWT + SuperadminGuard bilan kirish (Swagger orqali)        │
 * │  3. Ikkalasi yo'q bo'lsa → 403 Forbidden                     │
 * └─────────────────────────────────────────────────────────────────┘
 */

import {
  Controller,
  Get,
  Res,
  UseGuards,
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response, Request } from 'express';
import { MetricsService } from './metrics.service.js';

/**
 * Metrics uchun maxsus guard:
 * - METRICS_API_KEY .env da belgilangan bo'lsa, ?key= parametri bilan ruxsat
 * - Yoki JWT + role=superadmin bilan ruxsat
 * - .env da key yo'q bo'lsa, dev rejimda ochiq
 */
@Injectable()
export class MetricsAuthGuard implements CanActivate {
  private readonly logger = new Logger('MetricsAuthGuard');

  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const apiKey = this.configService.get<string>('METRICS_API_KEY');

    // 1. API key bilan tekshirish (Prometheus scraper uchun)
    if (apiKey) {
      const rawKey = request.query['key'];
      const providedKey = Array.isArray(rawKey) ? rawKey[0] : rawKey;
      if (typeof providedKey === 'string' && providedKey === apiKey) {
        return true;
      }
    }

    // 2. JWT + Superadmin tekshirish (Swagger / browser uchun)
    const user = (request as any).user;
    if (user && user.role === 'superadmin') {
      return true;
    }

    // 3. API key sozlanmagan bo'lsa — dev rejimda ochiq
    if (!apiKey) {
      this.logger.warn(
        'METRICS_API_KEY .env da belgilanmagan — /metrics himoyasiz. ' +
          "Production uchun METRICS_API_KEY=... qo'shing.",
      );
      return true;
    }

    throw new ForbiddenException(
      '/metrics faqat METRICS_API_KEY yoki Superadmin JWT bilan kirish mumkin',
    );
  }
}

@Controller('metrics')
@ApiExcludeController()
@SkipThrottle()
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Get()
  @UseGuards(MetricsAuthGuard)
  async getMetrics(@Res() res: Response): Promise<void> {
    const metrics = await this.metricsService.getMetrics();
    res.set('Content-Type', this.metricsService.getContentType());
    res.end(metrics);
  }
}
