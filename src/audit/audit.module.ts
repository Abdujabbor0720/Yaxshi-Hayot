/**
 * ============================================================================
 * AUDIT MODULE — Global Tizim Jurnali
 * ============================================================================
 *
 * Global modul — istalgan joyda AuditService inject qilinadi.
 * audit_logs jadvali TypeORM autoLoadEntities orqali yaratiladi.
 */

import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog } from './entities/audit-log.entity.js';
import { AuditService } from './audit.service.js';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([AuditLog])],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
