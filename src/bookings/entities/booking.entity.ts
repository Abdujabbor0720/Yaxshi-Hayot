/**
 * ============================================================================
 * BOOKING ENTITY — Stadion Band Qilish (Race Condition Himoyasi)
 * ============================================================================
 *
 * 200K CCU (Concurrent Users) yuklamada Race Condition himoyasi:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  IKKI BOSQICHLI HIMOYA STRATEGIYASI                            │
 * │                                                                │
 * │  1-QATLAM: PostgreSQL SELECT FOR UPDATE (Pessimistic Lock)     │
 * │     ┌───────────────────────────────────────────────────────┐  │
 * │     │  Bir vaqtda 200K foydalanuvchi band qilmoqchi →       │  │
 * │     │  SELECT ... FOR UPDATE bilan faqat 1 ta tranzaksiya   │  │
 * │     │  TimeSlot'ga yozish huquqini oladi.                   │  │
 * │     │  Qolganlari kutadi yoki ConflictException oladi.      │  │
 * │     └───────────────────────────────────────────────────────┘  │
 * │                                                                │
 * │  2-QATLAM: Optimistic Locking (@VersionColumn)                 │
 * │     ┌───────────────────────────────────────────────────────┐  │
 * │     │  Pessimistic lock'dan o'tib ketgan edge case'lar      │  │
 * │     │  uchun version ustuni orqali himoya.                  │  │
 * │     │  UPDATE ... WHERE version = X → agar version           │  │
 * │     │  o'zgargan bo'lsa → OptimisticLockVersionMismatchError │  │
 * │     └───────────────────────────────────────────────────────┘  │
 * │                                                                │
 * │  Status Lifecycle:                                              │
 * │  PENDING → ACCEPTED (egasi/admin tasdiqlaydi)                  │
 * │  PENDING → REJECTED (egasi/admin rad etadi)                    │
 * │  PENDING → EXPIRED  (vaqt o'tdi, Cron avtomatik)               │
 * │  ACCEPTED → CANCELLED (foydalanuvchi/egasi bekor qildi)        │
 * │  ACCEPTED → COMPLETED (Cron: vaqt oynasi tugadi)               │
 * └─────────────────────────────────────────────────────────────────┘
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { TimeSlot } from './time-slot.entity.js';

/**
 * Bron holati lifecycle:
 *
 * ```
 * [Foydalanuvchi band qiladi]
 *         │
 *         ▼
 *      PENDING ──────────────────────┐
 *    (egasi/admin javob kutilmoqda)  │
 *         │                          │
 *    ┌────┼──────┐                   │
 *    ▼    ▼      ▼                   ▼
 * ACCEPTED REJECTED  EXPIRED (Cron 24h)
 *    │
 *    ├─────────────┐
 *    ▼             ▼
 * CANCELLED    COMPLETED (Cron: endTime o'tdi)
 * ```
 */
export enum BookingStatus {
  /** Yaratildi, egasi/admin tasdiqlashini kutmoqda */
  PENDING = 'pending',
  /** Egasi/admin tasdiqladi — band qilingan */
  ACCEPTED = 'accepted',
  /** Egasi/admin rad etdi */
  REJECTED = 'rejected',
  /** Foydalanuvchi yoki egasi bekor qildi */
  CANCELLED = 'cancelled',
  /** Vaqt oynasi muvaffaqiyatli yakunlandi (cron) */
  COMPLETED = 'completed',
  /** 24 soat ichida tasdiqlanmadi (cron) */
  EXPIRED = 'expired',
}

@Entity('bookings')
@Index('idx_booking_status', ['status'])
@Index('idx_booking_stadium_status', ['stadiumId', 'status'])
@Index('idx_booking_user_status', ['userId', 'status'])
@Index('idx_booking_expires_at', ['expiresAt'])
export class Booking {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * Bron holati — PENDING dan boshlanadi.
   * Faqat tegishli o'tish qoidalari bo'yicha o'zgaradi.
   */
  @Column({
    type: 'enum',
    enum: BookingStatus,
    default: BookingStatus.PENDING,
  })
  status: BookingStatus;

  /** Foydalanuvchi izohi — bron qilishda yoziladi */
  @Column({ type: 'text', nullable: true })
  note: string | null;

  /**
   * Egasi/admin qaror sababi — accept/reject vaqtida yoziladi.
   * REJECTED bo'lsa → rad etish sababi.
   * ACCEPTED bo'lsa → qo'shimcha izoh.
   */
  @Column({ type: 'text', nullable: true })
  decisionReason: string | null;

  /**
   * Qaror qabul qilgan shaxs ID.
   * Stadion egasi yoki admin.
   */
  @Column({ type: 'uuid', nullable: true })
  decidedBy: string | null;

  /**
   * Qaror vaqti — ACCEPTED/REJECTED bo'lganda.
   */
  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  /**
   * Bron muddati tugash vaqti.
   * PENDING holatda: yaratilgandan 24 soat keyin.
   * Shu vaqtgacha tasdiqlanmasa → EXPIRED.
   */
  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ type: 'timestamptz', precision: 3 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', precision: 3 })
  updatedAt: Date;

  // ================================================================
  // RELATIONS
  // ================================================================

  @ManyToOne(() => User, (user) => user.bookings, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Index()
  @Column()
  userId: string;

  @OneToOne(() => TimeSlot, (timeSlot) => timeSlot.booking, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'timeSlotId' })
  timeSlot: TimeSlot;

  @Column({ unique: true })
  timeSlotId: string;

  @Index('idx_booking_stadium')
  @Column()
  stadiumId: string;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'decidedBy' })
  decider: User | null;
}
