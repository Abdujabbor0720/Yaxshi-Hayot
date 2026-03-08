/**
 * ============================================================================
 * INVOICE ENTITY — Telegram Payment Invoices
 * ============================================================================
 *
 * Telegram Bot Payments oqimi:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. Backend: createInvoiceLink() → Telegram API                │
 * │  2. Foydalanuvchi: Invoice'da "Pay" tugmasini bosadi           │
 * │  3. Telegram: pre_checkout_query → Webhook (≤10s javob!)       │
 * │  4. Backend: answerPreCheckoutQuery(ok=true)                   │
 * │  5. Telegram: To'lov amalga oshadi                             │
 * │  6. Telegram: successful_payment message → Webhook             │
 * │  7. Backend: Invoice status → PAID, bron tasdiqlanadi          │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Status Lifecycle:
 *   DRAFT → SENT → PRE_CHECKOUT → PAID
 *                               → FAILED
 *                               → REFUNDED
 *   DRAFT → EXPIRED (TTL tugadi)
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { Booking } from '../../bookings/entities/booking.entity.js';

/** Invoice holati */
export enum InvoiceStatus {
  /** Yaratildi, foydalanuvchiga yuborilmadi */
  DRAFT = 'draft',
  /** Foydalanuvchiga invoice link yuborildi */
  SENT = 'sent',
  /** pre_checkout_query qabul qilindi (10s countdown boshlandi) */
  PRE_CHECKOUT = 'pre_checkout',
  /** To'lov muvaffaqiyatli amalga oshdi */
  PAID = 'paid',
  /** To'lov amalga oshmadi yoki rad etildi */
  FAILED = 'failed',
  /** To'lov qaytarildi (refund) */
  REFUNDED = 'refunded',
  /** Muddati tugadi (72 soat) */
  EXPIRED = 'expired',
}

@Entity('invoices')
@Index('idx_invoice_status', ['status'])
@Index('idx_invoice_user', ['userId'])
@Index('idx_invoice_booking', ['bookingId'])
@Index('idx_invoice_tg_payment', ['telegramPaymentId'])
export class Invoice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // ================================================================
  // TO'LOV MA'LUMOTLARI
  // ================================================================

  /** Noyob to'lov identifikatori (Telegram payload sifatida yuboriladi) */
  @Column({ type: 'varchar', length: 128, unique: true })
  payload: string;

  /** Valyuta kodi (ISO 4217). Masalan: UZS, USD */
  @Column({ type: 'varchar', length: 3 })
  currency: string;

  /**
   * Umumiy summa — eng kichik birlikda.
   * UZS: 50000 so'm = 5000000 (100 tiyin = 1 so'm)
   * USD: $5.00 = 500 (100 cent = $1)
   */
  @Column({ type: 'bigint' })
  totalAmount: string; // bigint TypeORM da string qaytaradi

  /** Stadion nomi — invoice sarlavhasi */
  @Column({ type: 'varchar', length: 255 })
  title: string;

  /** Invoice tavsifi */
  @Column({ type: 'text' })
  description: string;

  // ================================================================
  // HOLAT VA TRACKING
  // ================================================================

  /** Invoice holati */
  @Column({
    type: 'enum',
    enum: InvoiceStatus,
    default: InvoiceStatus.DRAFT,
  })
  status: InvoiceStatus;

  /** Telegram'dan kelgan to'lov ID (successful_payment.telegram_payment_charge_id) */
  @Column({ type: 'varchar', length: 255, nullable: true })
  telegramPaymentId: string | null;

  /** Telegram provider to'lov ID (successful_payment.provider_payment_charge_id) */
  @Column({ type: 'varchar', length: 255, nullable: true })
  providerPaymentId: string | null;

  /** createInvoiceLink natijasi — foydalanuvchiga yuboriladigan havola */
  @Column({ type: 'text', nullable: true })
  invoiceLink: string | null;

  /** pre_checkout_query qabul qilingan vaqt */
  @Column({ type: 'timestamptz', nullable: true })
  preCheckoutAt: Date | null;

  /** To'lov amalga oshgan vaqt */
  @Column({ type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  /** Xatolik sababi (agar FAILED bo'lsa) */
  @Column({ type: 'text', nullable: true })
  failReason: string | null;

  /** Invoice muddati (default: 72 soat) */
  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  // ================================================================
  // TIMESTAMPS
  // ================================================================

  @CreateDateColumn({ type: 'timestamptz', precision: 3 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', precision: 3 })
  updatedAt: Date;

  // ================================================================
  // RELATIONS
  // ================================================================

  /** To'lov qilgan foydalanuvchi */
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'uuid' })
  userId: string;

  /** Tegishli bron (nullable — invoice bron'siz ham yaratilishi mumkin) */
  @ManyToOne(() => Booking, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'bookingId' })
  booking: Booking | null;

  @Column({ type: 'uuid', nullable: true })
  bookingId: string | null;
}
