/**
 * ============================================================================
 * ANALYSIS ASSIGNMENT ENTITY — Admin'ga Tayinlangan Shubhali Chat
 * ============================================================================
 *
 * Fair Distribution algoritmi:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  total_suspicious / online_admins_count = har admin'ga N chat  │
 * │                                                                │
 * │  1 suspicious chat = 1 admin — DUBLIKAT YO'Q                  │
 * │  Admin offline → task queue'ga qaytadi (re-assign)             │
 * │  BullMQ ack/nack semantikasi — ishonchli yetkazish            │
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
import { AnalysisSession } from './analysis-session.entity.js';

/** Assignment holati */
export enum AssignmentStatus {
  /** Navbatda — admin hali ko'rib chiqmagan */
  QUEUED = 'queued',
  /** Admin ko'rib chiqmoqda */
  IN_REVIEW = 'in_review',
  /** Admin yakunlagan */
  RESOLVED = 'resolved',
  /** Admin offline bo'ldi yoki vaqt tugadi — qayta taqsimlash kerak */
  RETURNED = 'returned',
}

@Entity('analysis_assignments')
@Index('idx_assignment_session', ['sessionId'])
@Index('idx_assignment_admin_status', ['assignedTo', 'status'])
@Index('idx_assignment_room', ['roomId', 'sessionId'], { unique: true })
export class AnalysisAssignment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Qaysi tahlil sessiyasiga tegishli */
  @Column({ type: 'uuid' })
  sessionId: string;

  /** Tayinlangan admin UUID */
  @Column({ type: 'uuid' })
  assignedTo: string;

  /** Tahlil qilingan chat xonasi UUID */
  @Column({ type: 'uuid' })
  roomId: string;

  /** AI klassifikatsiyasi — SUSPICIOUS yoki VIOLATION */
  @Column({ type: 'varchar', length: 20 })
  classification: string;

  /** AI ishonch darajasi (0.0 - 1.0) */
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
  confidence: number;

  /** AI tushuntirishi — nima uchun shubhali */
  @Column({ type: 'text', nullable: true })
  aiReason: string | null;

  /** Assignment holati */
  @Column({
    type: 'enum',
    enum: AssignmentStatus,
    default: AssignmentStatus.QUEUED,
  })
  status: AssignmentStatus;

  /** Admin qarori (ixtiyoriy izoh) */
  @Column({ type: 'text', nullable: true })
  adminNote: string | null;

  /** Admin'ga tayinlangan vaqt */
  @CreateDateColumn({ type: 'timestamptz', precision: 3 })
  createdAt: Date;

  /** Oxirgi yangilanish vaqti */
  @UpdateDateColumn({ type: 'timestamptz', precision: 3 })
  updatedAt: Date;

  /** Admin ko'rib chiqish vaqti */
  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  // ================================================================
  // RELATIONS
  // ================================================================

  @ManyToOne(() => AnalysisSession, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sessionId' })
  session: AnalysisSession;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'assignedTo' })
  assignee: User;
}
