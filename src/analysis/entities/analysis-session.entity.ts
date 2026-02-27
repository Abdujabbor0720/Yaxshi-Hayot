/**
 * ============================================================================
 * ANALYSIS SESSION ENTITY — Admin Tahlil Sessiyasi
 * ============================================================================
 *
 * Redlock bilan himoyalangan — faqat BITTA admin bir vaqtda tahlil qiladi.
 *
 * Lifecycle:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. Admin "Tahlil boshlash" tugmasini bosadi                    │
 * │  2. Redlock — boshqa admin tahlil qilayotganini tekshiradi      │
 * │  3. AnalysisSession RUNNING holatda yaratiladi                  │
 * │  4. N ta chat 50 tadan batch'larda Gemini Flash bilan scan      │
 * │  5. SAFE / SUSPICIOUS / VIOLATION klassifikatsiya               │
 * │  6. Admin real-time progress ko'radi (WebSocket)                │
 * │  7. Admin "Tahlil tugadi" → status = DISTRIBUTING               │
 * │  8. Shubhali chatlar adminlarga taqsimlanadi (BullMQ)           │
 * │  9. Barcha assignment'lar yakunlanganda → COMPLETED             │
 * └─────────────────────────────────────────────────────────────────┘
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

/** Tahlil sessiyasi holati */
export enum AnalysisSessionStatus {
  /** Tahlil davom etmoqda — chatlar skanerlanmoqda */
  RUNNING = 'running',
  /** Tahlil yakunlandi, natijalar taqsimlanmoqda */
  DISTRIBUTING = 'distributing',
  /** Barcha assignment'lar yakunlangan */
  COMPLETED = 'completed',
  /** Admin yoki tizim tomonidan bekor qilingan */
  CANCELLED = 'cancelled',
}

/** AI skanerlash natijasi klasifikatsiyasi */
export enum ChatClassification {
  /** Toza — hech qanday buzilish yo'q */
  SAFE = 'safe',
  /** Shubhali — admin ko'rib chiqishi kerak */
  SUSPICIOUS = 'suspicious',
  /** Aniq buzilish — zudlik bilan chora ko'rish kerak */
  VIOLATION = 'violation',
}

@Entity('analysis_sessions')
@Index('idx_analysis_session_status', ['status'])
@Index('idx_analysis_session_admin', ['adminId', 'createdAt'])
export class AnalysisSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Tahlilni boshlagan admin UUID */
  @Column({ type: 'uuid' })
  adminId: string;

  /** Sessiya holati */
  @Column({
    type: 'enum',
    enum: AnalysisSessionStatus,
    default: AnalysisSessionStatus.RUNNING,
  })
  status: AnalysisSessionStatus;

  /** Jami tahlil qilinishi kerak bo'lgan chatlar soni */
  @Column({ type: 'int', default: 0 })
  totalChats: number;

  /** Hozircha skanerdan o'tgan chatlar soni */
  @Column({ type: 'int', default: 0 })
  scannedChats: number;

  /** AI tomonidan SAFE deb aniqlangan chatlar */
  @Column({ type: 'int', default: 0 })
  safeCount: number;

  /** AI tomonidan SUSPICIOUS deb aniqlangan chatlar */
  @Column({ type: 'int', default: 0 })
  suspiciousCount: number;

  /** AI tomonidan VIOLATION deb aniqlangan chatlar */
  @Column({ type: 'int', default: 0 })
  violationCount: number;

  /** Tahlil boshlanish vaqti */
  @CreateDateColumn({ type: 'timestamptz', precision: 3 })
  createdAt: Date;

  /** Oxirgi yangilanish vaqti */
  @UpdateDateColumn({ type: 'timestamptz', precision: 3 })
  updatedAt: Date;

  /** Tahlil yakunlanish vaqti (null = hali yakunlanmagan) */
  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  // ================================================================
  // RELATIONS
  // ================================================================

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'adminId' })
  admin: User;
}
