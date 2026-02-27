/**
 * ============================================================================
 * ENCRYPTED MESSAGE ENTITY — Secret Chat Shifrlangan Xabar Blob'lari
 * ============================================================================
 *
 * MUHIM: Server xabar mazmunini BILMAYDI va OCHMAYDI.
 * Faqat shifrlangan blob saqlanadi — client tomonida decrypt qilinadi.
 *
 * Nima uchun blob saqlanadi:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. Offline delivery — peer offline bo'lsa, xabar saqlanadi     │
 * │  2. Sync — client qayta ulanganida o'tkazilmagan blob'larni     │
 * │     oladi                                                       │
 * │  3. Self-destruct — TTL o'tganda server blob'ni o'chiradi       │
 * │                                                                 │
 * │  Server qila OLMAYDI:                                           │
 * │  ✗ Xabarni o'qish (shifrlangan blob)                           │
 * │  ✗ AI moderatsiya (chunki matn ko'rinmaydi)                    │
 * │  ✗ Admin ko'rib chiqish (chunki decrypt kaliti yo'q)           │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Self-destruct TTL:
 * - expiresAt ustuniga PostgreSQL partial index
 * - Cron job (har 1 daqiqa) eskirgan blob'larni o'chiradi
 * - NULL expiresAt = doimiy (faqat qo'lda o'chirish)
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('encrypted_messages')
@Index('idx_enc_msg_room_created', ['roomId', 'createdAt'])
@Index('idx_enc_msg_recipient', ['recipientId', 'delivered'])
@Index('idx_enc_msg_expires', ['expiresAt'])
export class EncryptedMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Secret chat xonasi ID */
  @Column({ type: 'uuid' })
  roomId: string;

  /** Yuboruvchi UUID */
  @Column({ type: 'uuid' })
  senderId: string;

  /** Qabul qiluvchi UUID — offline delivery uchun */
  @Column({ type: 'uuid' })
  recipientId: string;

  /**
   * Shifrlangan xabar blob (Base64).
   * Server bu ma'lumotni OCHMAYDI — faqat saqlaydi va relay qiladi.
   * Tarkibi (client tomonida): AES-256-GCM(sharedSecret, nonce, plaintext)
   */
  @Column({ type: 'text' })
  encryptedBlob: string;

  /**
   * Initialization Vector / Nonce (Base64).
   * AES-GCM uchun 12 bayt nonce — har xabar uchun noyob.
   */
  @Column({ type: 'varchar', length: 64 })
  nonce: string;

  /** Xabar turi metadata (shifrlangan emas) */
  @Column({ type: 'varchar', length: 20, default: 'text' })
  messageType: string;

  /** Xabar qabul qiluvchiga yetkazilganmi */
  @Column({ type: 'boolean', default: false })
  delivered: boolean;

  /**
   * Self-destruct vaqti — NULL = doimiy.
   * PostgreSQL TIMESTAMPTZ — cron job orqali tozalanadi.
   */
  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  /** Blob yaratilgan vaqti */
  @CreateDateColumn({ type: 'timestamptz', precision: 3 })
  createdAt: Date;
}
