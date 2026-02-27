/**
 * ============================================================================
 * HTTP METRICS INTERCEPTOR — Har bir HTTP so'rovni Prometheus'ga yozish
 * ============================================================================
 *
 * Avtomatik ravishda barcha HTTP endpointlarga metrika qo'shadi:
 * - http_requests_total{method, route, status}
 * - http_request_duration_ms{method, route}
 */

import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import type { Request, Response } from 'express';
import { MetricsService } from '../metrics/metrics.service.js';

@Injectable()
export class HttpMetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const req = context.switchToHttp().getRequest<Request>();
    const start = performance.now();

    // Route pattern olish (parametrsiz, masalan /api/v1/stadiums/:id)
    const route = req.route?.path || req.path || 'unknown';
    const method = req.method;

    return next.handle().pipe(
      tap({
        next: () => {
          const res = context.switchToHttp().getResponse<Response>();
          const duration = performance.now() - start;
          const status = String(res.statusCode);

          this.metrics.httpRequestsTotal.inc({ method, route, status });
          this.metrics.httpRequestDuration.observe({ method, route }, duration);
        },
        error: () => {
          const duration = performance.now() - start;
          this.metrics.httpRequestsTotal.inc({ method, route, status: '500' });
          this.metrics.httpRequestDuration.observe({ method, route }, duration);
        },
      }),
    );
  }
}
