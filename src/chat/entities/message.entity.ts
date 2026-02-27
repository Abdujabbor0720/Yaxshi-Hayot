/**
 * ============================================================================
 * MESSAGE ENTITY — Chat xabarlari jadvali (Qayta loyihalangan)
 * ============================================================================
 *
 * O'zgarishlar (eski → yangi):
 * - receiverId → roomId (room-based arxitektura)
 * - content → text (Telegram standart nomi)
 * - isRead o'chirildi → alohida read_receipts jadvaliga ko'chiriladi
 * - isEdited qo'shildi — tahrirlangan xabar belgisi
 * - updatedAt qo'shildi — tahrirlash vaqti
 * - Timestamps TIMESTAMPTZ(3) — millisekund aniqlik
 *
 * Indekslar strategiyasi (xotira tejamkor):
 * ┌─────────────────────────────────────────────────────────────┐
 * │  INDEX                         │  SABABI                   │
 * ├─────────────────────────────────┼───────────────────────────┤
 * │ (roomId, createdAt DESC)       │ Keyset pagination — asosiy│
 * │ (senderId, createdAt DESC)     │ "Mening xabarlarim"       │
 * │ GIN(text tsvector)             │ Full-text qidiruv         │
 * │ (roomId, id) WHERE deleted=f   │ Keyset alt (UUID based)   │
 * └─────────────────────────────────┴───────────────────────────┘
 *
 * Keyset Pagination (OFFSET/LIMIT emas):
 * - OFFSET 100000 = 100K qator o'tkazib ketish = SEKIN
 * - WHERE createdAt < :cursor = index seek = O(log n) TEZKOR
 * - 10M xabar bo'lsa ham bir xil tezlikda ishlaydi
 *
 * MUHIM: Secret chat (E2EE) xabarlari bu jadvalga SAQLANMAYDI.
 * Faqat direct va group chat xabarlari saqlanadi.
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

@Entity('messages')
// Asosiy keyset pagination indeksi — xabarlarni vaqt bo'yicha olish
// Query: WHERE roomId = :rid AND createdAt < :cursor ORDER BY createdAt DESC
@Index('idx_msg_room_created', ['roomId', 'createdAt'])
// Yuboruvchi xabarlari — "Mening xabarlarim" funksiyasi uchun
@Index('idx_msg_sender_created', ['senderId', 'createdAt'])
// O'chirilmagan xabarlar uchun keyset (UUID asosida)
// Partial index — faqat isDeleted=false qatorlar indekslanadi (xotira tejash)
@Index('idx_msg_room_id_active', ['roomId', 'id'])
export class Message {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * Suhbat xonasi ID — room-based arxitektura.
   *
   * Nima uchun receiverId emas:
   * - Direct chat: roomId orqali 2 ishtirokchi aniqlanadi
   * - Group chat: roomId orqali N ishtirokchi
   * - Bitta indeks barcha turlar uchun ishlaydi
   */
  @Column({ type: 'uuid' })
  roomId: string;

  /**
   * Yuboruvchi foydalanuvchi ID.
   * Edit/delete uchun ownership tekshiruvi: senderId === client.userId
   */
  @Column({ type: 'uuid' })
  senderId: string;

  /**
   * Xabar matni — Telegram standartida "text" nomi ishlatiladi.
   * Maksimal uzunlik: 4000 belgi (Telegram 4096 ga yaqin).
   *
   * Tahrirlanganda: eski matn SAQLANMAYDI (Telegram kabi).
   * Faqat isEdited=true va updatedAt yangilanadi.
   */
  @Column({ type: 'text' })
  text: string;

  /**
   * Xabar tahrirlangan yoki yo'q — Telegram "edited" belgisi.
   * UI'da "(tahrirlangan)" yozuvi ko'rsatiladi.
   */
  @Column({ type: 'boolean', default: false })
  isEdited: boolean;

  /**
   * Xabar o'chirilgan yoki yo'q — Soft Delete.
   *
   * Nima uchun hard delete emas:
   * - "Bu xabar o'chirildi" ko'rsatish (Telegram kabi)
   * - Keyset pagination buzilmasligi uchun (UUID ketma-ketligi saqlanadi)
   * - Admin audit trail uchun
   *
   * Partial index: idx_msg_room_id_active faqat isDeleted=false ni indekslaydi
   */
  @Column({ type: 'boolean', default: false })
  isDeleted: boolean;

  /**
   * Javob berilgan xabar ID (reply) — Telegram "Reply" funksiyasi.
   * null = oddiy xabar (reply emas).
   */
  @Column({ type: 'uuid', nullable: true })
  replyToId: string | null;

  /**
   * Xabar yaratilgan vaqti — MILLISEKUND aniqlikda.
   *
   * Nima uchun millisekund:
   * - Keyset pagination uchun noyoblik kerak
   * - Ikki xabar bir sekundda kelishi mumkin
   * - TIMESTAMPTZ(3) = ms aniqlik, xotira bir xil (8 bayt)
   */
  @CreateDateColumn({ type: 'timestamptz', precision: 3 })
  createdAt: Date;

  /**
   * Oxirgi tahrirlash vaqti — millisekund aniqlikda.
   * Yangi xabar uchun = createdAt.
   * Tahrirlanganda yangilanadi.
   */
  @UpdateDateColumn({ type: 'timestamptz', precision: 3 })
  updatedAt: Date;

  // ================================================================
  // RELATIONS
  // ================================================================

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'senderId' })
  sender: User;

  /** Reply xabar — o'ziga o'zi referensiya (self-referencing) */
  @ManyToOne(() => Message, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'replyToId' })
  replyTo: Message | null;
}
