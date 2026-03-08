/**
 * ============================================================================
 * TIME SLOT ENTITY — Vaqt Oynasi (Optimistic Locking bilan)
 * ============================================================================
 *
 * Race Condition Himoyasi — Ikki qatlamli:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  @VersionColumn() — Optimistic Locking (2-qatlam)              │
 * │                                                                │
 * │  Har bir UPDATE da version avtomatik +1 oshadi.                │
 * │  Agar ikki tranzaksiya bir vaqtda o'qib, yozmoqchi bo'lsa:    │
 * │                                                                │
 * │  T1: SELECT (version=1) → UPDATE SET version=2 ✅ (birinchi)   │
 * │  T2: SELECT (version=1) → UPDATE SET version=2 ❌ (conflict!)  │
 * │                                                                │
 * │  T2 ning UPDATE'i WHERE version=1 shartiga mos kelmaydi,       │
 * │  chunki T1 allaqachon version=2 qilgan.                        │
 * │  → OptimisticLockVersionMismatchError tashlanadi.              │
 * │                                                                │
 * │  Bu SELECT FOR UPDATE (pessimistic) bilan BIRGA ishlaydi.      │
 * │  Pessimistic lock — asosiy himoya.                             │
 * │  Optimistic lock — qo'shimcha xavfsizlik tarmog'i.             │
 * └─────────────────────────────────────────────────────────────────┘
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  OneToOne,
  VersionColumn,
} from 'typeorm';
import { Stadium } from '../../stadiums/entities/stadium.entity.js';
import { Booking } from './booking.entity.js';

export enum TimeSlotStatus {
  /** Bo'sh — band qilish mumkin */
  AVAILABLE = 'available',
  /** PENDING bron mavjud — band qilishga ruxsat berilmaydi */
  HOLD = 'hold',
  /** Tasdiqlangan bron — band */
  BOOKED = 'booked',
}

@Entity('time_slots')
@Index(['stadium', 'date', 'startTime'], { unique: true })
export class TimeSlot {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'time' })
  startTime: string;

  @Column({ type: 'time' })
  endTime: string;

  @Column({
    type: 'enum',
    enum: TimeSlotStatus,
    default: TimeSlotStatus.AVAILABLE,
  })
  status: TimeSlotStatus;

  /**
   * Optimistic Locking uchun version ustuni.
   *
   * TypeORM har bir save() da avtomatik +1 qiladi.
   * Agar boshqa tranzaksiya allaqachon o'zgartirgan bo'lsa →
   * OptimisticLockVersionMismatchError tashlanadi.
   *
   * Bu SELECT FOR UPDATE bilan BIRGA ishlaydi:
   * - Pessimistic lock: tranzaksiya darajasida (DB qulflaydi)
   * - Optimistic lock: dastur darajasida (version tekshiradi)
   */
  @VersionColumn()
  version: number;

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => Stadium, (stadium) => stadium.timeSlots, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'stadiumId' })
  stadium: Stadium;

  @Index('idx_timeslot_stadium')
  @Column()
  stadiumId: string;

  @OneToOne(() => Booking, (booking) => booking.timeSlot, { nullable: true })
  booking: Booking;
}
