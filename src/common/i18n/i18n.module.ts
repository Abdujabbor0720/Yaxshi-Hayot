/**
 * ============================================================================
 * I18N MODULE — Tarjima Tizimi
 * ============================================================================
 *
 * Global modul — istalgan joyda I18nService inject qilinadi.
 * I18nMiddleware — AppModule.configure() da ro'yxatga olinadi.
 *
 * Foydalanish:
 *   constructor(private readonly i18n: I18nService) {}
 *   this.i18n.t('booking.created', req.lang);
 */

import { Global, Module } from '@nestjs/common';
import { I18nService } from './i18n.service.js';

@Global()
@Module({
  providers: [I18nService],
  exports: [I18nService],
})
export class I18nModule {}
