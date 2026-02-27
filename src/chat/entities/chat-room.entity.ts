/**
 * ============================================================================
 * CHAT ROOM ENTITY — Suhbat xonalari (Dual-Chat Architecture)
 * ============================================================================
 *
 * Dual-Chat tizimi:
 * ┌─────────────────────────────────────────────────────────────┐
 * │                    CHAT ROOM TYPES                         │
 * │                                                            │
 * │  ┌─────────────┐  ┌─────────────┐  ┌──────────────────┐   │
 * │  │   DIRECT    │  │    GROUP    │  │     SECRET       │   │
 * │  │ 1:1 suhbat  │  │ guruh chat  │  │ E2EE shifrlangan │   │
 * │  │ DB saqlash  │  │ DB saqlash  │  │ DB'da YO'Q       │   │
 * │  └─────────────┘  └─────────────┘  └──────────────────┘   │
 * └─────────────────────────────────────────────────────────────┘
 *
 * Secret Chat xususiyatlari:
 * - Xabarlar serverda SAQLANMAYDI
 * - Diffie-Hellman kalit almashinuvi
 * - Faqat encrypted blob tranzit
 * - Self-destruct timer
 * - Screenshot bildirishnomasi
 *
 * Indekslar:
 * - participants gin indeks — ishtirokchilarni tezkor qidirish
 * - type + updatedAt — chat ro'yxatini vaqt bo'yicha olish
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/** Suhbat xonasi turi */
export enum ChatRoomType {
  /** Oddiy 1:1 suhbat — xabarlar DB'da saqlanadi */
  DIRECT = 'direct',
  /** Guruh suhbati — xabarlar DB'da saqlanadi */
  GROUP = 'group',
  /** Maxfiy suhbat — xabarlar serverda SAQLANMAYDI (E2EE) */
  SECRET = 'secret',
}

@Entity('chat_rooms')
@Index('idx_chat_rooms_type_updated', ['type', 'updatedAt'])
export class ChatRoom {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * Suhbat turi — direct, group yoki secret.
   * Secret turda xabarlar bazada saqlanMAYDI.
   */
  @Column({
    type: 'enum',
    enum: ChatRoomType,
    default: ChatRoomType.DIRECT,
  })
  type: ChatRoomType;

  /**
   * Xona nomi — guruh suhbatlari uchun.
   * Direct va secret'da null (ikki ishtirokchi nomi ko'rsatiladi).
   */
  @Column({ type: 'varchar', length: 200, nullable: true })
  name: string | null;

  /**
   * Ishtirokchilar UUID ro'yxati — GIN indeks bilan tezkor qidirish.
   *
   * Nima uchun Array (alohida jadval emas):
   * - Direct chat = 2 kishi, Group = 2-256 kishi
   * - Alohida join table = qo'shimcha JOIN = sekinroq
   * - PostgreSQL GIN array indeks = O(1) "contains" qidirish
   * - @> operatori bilan: WHERE participants @> ARRAY['userId']
   */
  @Column('uuid', { array: true })
  participants: string[];

  /**
   * Xona yaratuvchisi (admin/owner) — guruh uchun muhim.
   */
  @Column({ type: 'uuid' })
  createdBy: string;

  /**
   * Oxirgi xabar matni — chat ro'yxatida ko'rsatish uchun.
   * Direct/group: haqiqiy xabar.
   * Secret: '🔒 Maxfiy xabar' (asl matn YO'Q).
   */
  @Column({ type: 'varchar', length: 200, nullable: true })
  lastMessagePreview: string | null;

  /**
   * Oxirgi xabar vaqti — chat ro'yxatini saralash uchun.
   * Millisekund aniqlikda (TIMESTAMPTZ).
   */
  @Column({ type: 'timestamptz', nullable: true })
  lastMessageAt: Date | null;

  /**
   * Secret chat: Self-destruct timer (soniya).
   * 0 = o'chirilmaydi (faqat qo'lda).
   * Faqat SECRET turda ishlatiladi.
   */
  @Column({ type: 'int', default: 0 })
  selfDestructSeconds: number;

  /** Xona yaratilgan vaqti — millisekund aniqlikda */
  @CreateDateColumn({ type: 'timestamptz', precision: 3 })
  createdAt: Date;

  /** Oxirgi yangilanish — millisekund aniqlikda */
  @UpdateDateColumn({ type: 'timestamptz', precision: 3 })
  updatedAt: Date;
}
