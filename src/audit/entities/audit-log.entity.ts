/**
 * ============================================================================
 * AUDIT LOG ENTITY — Tizim O'zgarishlar Jurnali
 * ============================================================================
 *
 * Barcha muhim tizim hodisalarini qayd qilish:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  • Stadium status o'zgarishi (faollashtirish/nofaollashtirish)  │
 * │  • Admin login (muvaffaqiyatli/muvaffaqiyatsiz)                 │
 * │  • Rol o'zgarishlari (user → admin, admin → user)               │
 * │  • Admin yaratish/deaktivatsiya                                 │
 * │  • Bron holati o'zgarishi (tasdiqlash/rad etish)                │
 * │  • Tizim sozlamalari o'zgarishi                                 │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Indekslangan: actor, action, targetType+targetId, createdAt DESC.
 * 90 kundan eski yozuvlar cron bilan tozalanadi.
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/** Audit hodisa turlari */
export enum AuditAction {
  // Auth hodisalari
  ADMIN_LOGIN_SUCCESS = 'admin.login.success',
  ADMIN_LOGIN_FAILED = 'admin.login.failed',
  ADMIN_CREATED = 'admin.created',
  ADMIN_UPDATED = 'admin.updated',
  ADMIN_DEACTIVATED = 'admin.deactivated',

  // User hodisalari
  USER_ROLE_CHANGED = 'user.role.changed',
  USER_BLOCKED = 'user.blocked',
  USER_UNBLOCKED = 'user.unblocked',

  // Stadium hodisalari
  STADIUM_ACTIVATED = 'stadium.activated',
  STADIUM_DEACTIVATED = 'stadium.deactivated',
  STADIUM_DELETED = 'stadium.deleted',

  // Booking hodisalari
  BOOKING_CONFIRMED = 'booking.confirmed',
  BOOKING_REJECTED = 'booking.rejected',
  BOOKING_CANCELLED_BY_ADMIN = 'booking.cancelled_by_admin',

  // Tizim hodisalari
  SETTINGS_CHANGED = 'settings.changed',
  THROTTLE_LIMIT_CHANGED = 'throttle.limit.changed',
  SYSTEM_MAINTENANCE = 'system.maintenance',
}

/** Target turi */
export enum AuditTargetType {
  USER = 'user',
  ADMIN = 'admin',
  STADIUM = 'stadium',
  BOOKING = 'booking',
  SYSTEM = 'system',
}

@Entity('audit_logs')
@Index(['createdAt'])
@Index(['action'])
@Index(['targetType', 'targetId'])
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * Harakatni bajargan shaxs identifikatori.
   * Admin uchun: admin.id
   * System uchun: 'system'
   */
  @Index()
  @Column({ type: 'varchar', length: 100 })
  actor: string;

  /** Harakatni bajargan shaxs nomi (log o'qish uchun qulay) */
  @Column({ type: 'varchar', length: 200, nullable: true })
  actorName: string | null;

  /** Hodisa turi */
  @Column({ type: 'varchar', length: 60 })
  action: AuditAction;

  /** Maqsad turi (user, admin, stadium, booking, system) */
  @Column({ type: 'varchar', length: 30 })
  targetType: AuditTargetType;

  /** Maqsad ID (entity uuid) */
  @Column({ type: 'varchar', length: 100, nullable: true })
  targetId: string | null;

  /** Maqsad nomi (log o'qish uchun qulay) */
  @Column({ type: 'varchar', length: 200, nullable: true })
  targetName: string | null;

  /** O'zgarish tafsilotlari — JSON formatida */
  @Column({ type: 'jsonb', nullable: true })
  details: Record<string, unknown> | null;

  /** IP manzili */
  @Column({ type: 'varchar', length: 45, nullable: true })
  ipAddress: string | null;

  /** User-Agent */
  @Column({ type: 'varchar', length: 500, nullable: true })
  userAgent: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
