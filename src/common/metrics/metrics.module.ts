/**
 * ============================================================================
 * METRICS MODULE — Prometheus Observability
 * ============================================================================
 *
 * Global module — barcha service'lar MetricsService'ni inject qila oladi.
 */

import { Module, Global } from '@nestjs/common';
import { MetricsService } from './metrics.service.js';
import { MetricsController } from './metrics.controller.js';
import { MetricsAuthGuard } from './metrics.controller.js';

@Global()
@Module({
  controllers: [MetricsController],
  providers: [MetricsService, MetricsAuthGuard],
  exports: [MetricsService],
})
export class MetricsModule {}
