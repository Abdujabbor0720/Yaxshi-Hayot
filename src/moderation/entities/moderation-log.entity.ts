/**
 * ============================================================================
 * MODERATION LOG ENTITY — AI Moderatsiya jurnali
 * ============================================================================
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │                   MODERATSIYA OQIMI                            │
 * │                                                                │
 * │  Xabar → BullMQ → Gemini AI → Tahlil natijasi                │
 * │                                                                │
 * │  Agar flag qilinsa:                                            │
 * │  ┌───────────────────────────────────────────────────────────┐ │
 * │  │  ModerationLog (PENDING)                                  │ │
 * │  │  → Admin WebSocket xabarnoma                              │ │
 * │  │  → Admin qaror: APPROVED / EDITED / REJECTED              │ │
 * │  └───────────────────────────────────────────────────────────┘ │
 * │                                                                │
 * │  Status lifecycle:                                             │
 * │  PENDING → APPROVED (ogohlantirish foydalanuvchiga yuboriladi)│
 * │  PENDING → EDITED   (admin tahrirlagan ogohlantirish)         │
 * │  PENDING → REJECTED (ogohlantirish bekor qilinadi)            │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * MUHIM: Secret Chat xabarlari bu jadvalga TEGMAYDI.
 * Faqat Standard Chat (DIRECT/GROUP) xabarlari moderatsiya qilinadi.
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
import { Message } from '../../chat/entities/message.entity.js';

/** Moderatsiya holati */
export enum ModerationStatus {
  /** AI flag qildi, admin ko'rib chiqishi kutilmoqda */
  PENDING = 'pending',
  /** Admin tasdiqladi — ogohlantirish foydalanuvchiga yuborildi */
  APPROVED = 'approved',
  /** Admin tahrirladi va tasdiqladi — tahrirlangan ogohlantirish yuborildi */
  EDITED = 'edited',
  /** Admin rad etdi — ogohlantirish bekor qilindi */
  REJECTED = 'rejected',
}

/** AI tomonidan aniqlangan buzilish kategoriyalari */
export enum ViolationCategory {
  /** Haqorat — shaxsga qaratilgan haqorat */
  INSULT = 'insult',
  /** Behayolik — yomon so'zlar, vulgar ifodalar */
  PROFANITY = 'profanity',
  /** Tahdid — jismoniy yoki boshqa tahdidlar */
  THREAT = 'threat',
  /** Nafrat — irqiy, diniy, jinsiy nafrat */
  HATE_SPEECH = 'hate_speech',
  /** Spam — takroriy yoki reklama xabarlari */
  SPAM = 'spam',
  /** Xavfsizlik — shaxsiy ma'lumotlar tarqatish, fishing */
  SECURITY = 'security',
  /** Boshqa buzilish */
  OTHER = 'other',
}

@Entity('moderation_logs')
@Index('idx_moderation_status', ['status'])
@Index('idx_moderation_message', ['messageId'])
@Index('idx_moderation_sender_created', ['senderId', 'createdAt'])
@Index('idx_moderation_room_created', ['roomId', 'createdAt'])
export class ModerationLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // ================================================================
  // XABAR KONTEKSTI
  // ================================================================

  /** Moderatsiya qilingan xabar ID */
  @Column({ type: 'uuid' })
  messageId: string;

  /** Xabar yuborilgan xona ID */
  @Column({ type: 'uuid' })
  roomId: string;

  /** Xabar yuborgan foydalanuvchi ID */
  @Column({ type: 'uuid' })
  senderId: string;

  /**
   * Xabar matni — AI tahlili vaqtidagi asl matn.
   * Foydalanuvchi keyinchalik tahrirlasa ham, bu yerda asl nusxa saqlanadi.
   */
  @Column({ type: 'text' })
  originalText: string;

  // ================================================================
  // AI TAHLIL NATIJALARI
  // ================================================================

  /**
   * AI tomonidan aniqlangan buzilish kategoriyasi.
   */
  @Column({
    type: 'enum',
    enum: ViolationCategory,
    default: ViolationCategory.OTHER,
  })
  category: ViolationCategory;

  /**
   * AI ishonch darajasi — 0.0 dan 1.0 gacha.
   * 0.7+ = yuqori ishonch, 0.5-0.7 = o‘rtacha, 0.5- = past.
   *
   * MUHIM: PostgreSQL decimal/numeric string qaytaradi.
   * Transformer runtime'da number tipiga aylantiradi.
   */
  @Column({
    type: 'decimal',
    precision: 4,
    scale: 3,
    default: 0,
    transformer: {
      to: (value: number): number => value,
      from: (value: string | number): number => parseFloat(String(value)) || 0,
    },
  })
  confidenceScore: number;

  /**
   * AI tomonidan yozilgan tushuntirish — nima uchun flag qilingan.
   * Admin uchun kontekst beradi.
   */
  @Column({ type: 'text' })
  aiReason: string;

  /**
   * AI tomonidan taklif qilingan ogohlantirish matni.
   * Admin buni tahrirlashi yoki tasdiqlashi mumkin.
   */
  @Column({ type: 'text' })
  aiSuggestedWarning: string;

  // ================================================================
  // ADMIN QAROR
  // ================================================================

  /** Moderatsiya holati */
  @Column({
    type: 'enum',
    enum: ModerationStatus,
    default: ModerationStatus.PENDING,
  })
  status: ModerationStatus;

  /** Qaror qabul qilgan admin ID (null = hali ko'rib chiqilmagan) */
  @Column({ type: 'uuid', nullable: true })
  reviewedBy: string | null;

  /** Admin qaror vaqti */
  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  /**
   * Admin tomonidan tahrirlangan ogohlantirish matni.
   * Faqat status=EDITED bo'lganda ishlatiladi.
   * null = admin tahrirlaMAGAN (APPROVED yoki REJECTED).
   */
  @Column({ type: 'text', nullable: true })
  adminEditedWarning: string | null;

  /** Admin izohi — nima uchun tasdiqlangan/rad etilgan */
  @Column({ type: 'text', nullable: true })
  adminNote: string | null;

  // ================================================================
  // TIMESTAMPS
  // ================================================================

  /** Log yaratilgan vaqti (AI flag qilgan vaqt) */
  @CreateDateColumn({ type: 'timestamptz', precision: 3 })
  createdAt: Date;

  /** Oxirgi yangilanish vaqti */
  @UpdateDateColumn({ type: 'timestamptz', precision: 3 })
  updatedAt: Date;

  // ================================================================
  // RELATIONS
  // ================================================================

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'senderId' })
  sender: User;

  @ManyToOne(() => Message, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'messageId' })
  message: Message;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'reviewedBy' })
  reviewer: User | null;
}
