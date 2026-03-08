import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
  Injectable,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { I18nService } from '../i18n/i18n.service.js';
import type {
  HapticType,
  AlertType,
} from '../interceptors/unified-response.interceptor.js';

@Injectable()
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);
  private readonly isProd = process.env.APP_ENV === 'production';

  constructor(private readonly i18nService?: I18nService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const lang = request.lang || 'uz';
    let status: number;
    let message: string | object;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      message =
        typeof res === 'string' ? res : (res as Record<string, unknown>);
    } else {
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      // Production: generic xabar (stack trace yashiriladi)
      // Development: to'liq xatolik ma'lumoti
      message = this.isProd
        ? 'Internal server error'
        : `Internal server error: ${exception instanceof Error ? exception.message : 'Unknown'}`;

      this.logger.error(
        `Unexpected error: ${exception instanceof Error ? exception.message : 'Unknown error'}`,
        // Stack trace faqat development'da logga yoziladi
        !this.isProd && exception instanceof Error
          ? exception.stack
          : undefined,
      );
    }

    // ── i18n tarjima — status code asosida default xabar ────────
    const translatedMessage = this.translateByStatus(status, lang);

    // ── Haptic metadata — error response uchun ──────────────────
    const haptic: HapticType = status >= 500 ? 'error' : 'warning';
    const alert: AlertType = status >= 500 ? 'modal' : 'toast';

    const body: Record<string, unknown> = {
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      ...(typeof message === 'object' ? message : { message }),
      _metadata: {
        haptic,
        alert,
        ts: Date.now(),
        lang,
      },
    };

    // Agar message string bo'lsa va tarjima mavjud — tarjima qo'shish
    if (translatedMessage && typeof body['message'] === 'string') {
      body['localizedMessage'] = translatedMessage;
    }

    response.status(status).json(body);
  }

  /**
   * HTTP status code asosida tarjima olish.
   */
  private translateByStatus(status: number, lang: string): string | undefined {
    if (!this.i18nService) return undefined;

    const statusMap: Record<number, string> = {
      400: 'common.bad_request',
      401: 'common.unauthorized',
      403: 'common.forbidden',
      404: 'common.not_found',
      409: 'common.conflict',
      429: 'common.too_many_requests',
      500: 'common.internal_error',
    };

    const key = statusMap[status];
    if (!key) return undefined;

    return this.i18nService.t(key, lang);
  }
}
