/**
 * ============================================================================
 * AUDIT SERVICE — Tizim Hodisalar Jurnali
 * ============================================================================
 *
 * Asosiy funksiyalar:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  log()           — yangi audit yozuv yaratish (async, non-blocking) │
 * │  query()         — audit loglarni filtrlash va sahifalash         │
 * │  getByTarget()   — muayyan entity uchun barcha hodisalar         │
 * │  getByActor()    — muayyan admin uchun barcha harakatlari        │
 * │  cleanup()       — 90 kundan eski yozuvlarni tozalash (cron)    │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * log() metodi fire-and-forget — xatolik bo'lsa ham asosiy operatsiyani
 * bloklamaydi. Audit yozish xatoligi faqat Logger orqali qayd qilinadi.
 */

import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  AuditLog,
  AuditAction,
  AuditTargetType,
} from './entities/audit-log.entity.js';

/** Audit log yaratish uchun DTO */
export interface CreateAuditLogDto {
  actor: string;
  actorName?: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId?: string;
  targetName?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}

/** Audit loglarni filtrlash uchun DTO */
export interface AuditQueryDto {
  action?: AuditAction;
  targetType?: AuditTargetType;
  targetId?: string;
  actor?: string;
  from?: Date;
  to?: Date;
  page?: number;
  limit?: number;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  /** Eski audit loglarni saqlash muddati — 90 kun */
  private readonly RETENTION_DAYS = 90;

  constructor(
    @InjectRepository(AuditLog)
    private readonly auditRepository: Repository<AuditLog>,
  ) {}

  // ================================================================
  // LOG — Yangi yozuv yaratish (fire-and-forget)
  // ================================================================

  /**
   * Audit log yozish — async, non-blocking.
   * Xatolik bo'lsa asosiy operatsiya bloklanmaydi.
   *
   * @example
   *   auditService.log({
   *     actor: admin.id,
   *     actorName: admin.username,
   *     action: AuditAction.ADMIN_LOGIN_SUCCESS,
   *     targetType: AuditTargetType.ADMIN,
   *     targetId: admin.id,
   *     ipAddress: req.ip,
   *   });
   */
  log(dto: CreateAuditLogDto): void {
    // Fire-and-forget — catch xatolikni faqat logga yozish
    this.writeLog(dto).catch((err) => {
      this.logger.error(
        `Audit log yozishda xatolik: ${dto.action} → ${err.message}`,
      );
    });
  }

  /**
   * Audit log yozish va yaratilgan yozuvni qaytarish (awaitable).
   * Admin endpointlardan foydalanish uchun.
   */
  async logAndReturn(dto: CreateAuditLogDto): Promise<AuditLog> {
    return this.writeLog(dto);
  }

  private async writeLog(dto: CreateAuditLogDto): Promise<AuditLog> {
    const entry = this.auditRepository.create({
      actor: dto.actor,
      actorName: dto.actorName || null,
      action: dto.action,
      targetType: dto.targetType,
      targetId: dto.targetId || null,
      targetName: dto.targetName || null,
      details: dto.details || null,
      ipAddress: dto.ipAddress?.substring(0, 45) || null,
      userAgent: dto.userAgent?.substring(0, 500) || null,
    });

    return this.auditRepository.save(entry);
  }

  // ================================================================
  // QUERY — Audit loglarni qidirish
  // ================================================================

  /**
   * Audit loglarni filtrlash va sahifalash.
   */
  async query(dto: AuditQueryDto): Promise<{
    data: AuditLog[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = dto.page ?? 1;
    const limit = Math.min(dto.limit ?? 50, 100);
    const skip = (page - 1) * limit;

    const qb = this.auditRepository
      .createQueryBuilder('audit')
      .orderBy('audit.createdAt', 'DESC');

    if (dto.action) {
      qb.andWhere('audit.action = :action', { action: dto.action });
    }
    if (dto.targetType) {
      qb.andWhere('audit.targetType = :targetType', {
        targetType: dto.targetType,
      });
    }
    if (dto.targetId) {
      qb.andWhere('audit.targetId = :targetId', { targetId: dto.targetId });
    }
    if (dto.actor) {
      qb.andWhere('audit.actor = :actor', { actor: dto.actor });
    }
    if (dto.from) {
      qb.andWhere('audit.createdAt >= :from', { from: dto.from });
    }
    if (dto.to) {
      qb.andWhere('audit.createdAt <= :to', { to: dto.to });
    }

    const [data, total] = await qb.take(limit).skip(skip).getManyAndCount();

    return { data, total, page, limit };
  }

  /**
   * Muayyan entity uchun barcha audit hodisalari.
   */
  async getByTarget(
    targetType: AuditTargetType,
    targetId: string,
    limit = 50,
  ): Promise<AuditLog[]> {
    return this.auditRepository.find({
      where: { targetType, targetId },
      order: { createdAt: 'DESC' },
      take: Math.min(limit, 100),
    });
  }

  /**
   * Muayyan actor uchun barcha harakatlari.
   */
  async getByActor(actor: string, limit = 50): Promise<AuditLog[]> {
    return this.auditRepository.find({
      where: { actor },
      order: { createdAt: 'DESC' },
      take: Math.min(limit, 100),
    });
  }

  // ================================================================
  // CLEANUP — Eski yozuvlarni tozalash
  // ================================================================

  /**
   * 90 kundan eski audit loglarni tozalash.
   * Har kuni yarim tunda ishga tushadi.
   */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async cleanup(): Promise<void> {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - this.RETENTION_DAYS);

    const result = await this.auditRepository.delete({
      createdAt: LessThan(cutoff),
    });

    if (result.affected && result.affected > 0) {
      this.logger.log(
        `🧹 Audit cleanup: ${result.affected} ta eski yozuv o'chirildi (>${this.RETENTION_DAYS} kun)`,
      );
    }
  }
}
