/**
 * ============================================================================
 * CALL LOG ENTITY — Stadion telefon qo'ng'iroq logi
 * ============================================================================
 *
 * Har bir qo'ng'iroq qayd qilinadi — analytics va stadion egasi uchun.
 * Redis HINCRBY real-time counter + PostgreSQL persistent log.
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { Stadium } from '../../stadiums/entities/stadium.entity.js';

@Entity('call_logs')
@Index('idx_call_log_stadium', ['stadiumId'])
@Index('idx_call_log_user', ['userId'])
@Index('idx_call_log_stadium_date', ['stadiumId', 'createdAt'])
export class CallLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ nullable: true })
  userId: string;

  @ManyToOne(() => Stadium, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'stadiumId' })
  stadium: Stadium;

  @Column()
  stadiumId: string;

  /** IP manzil — spam prevention uchun */
  @Column({ type: 'varchar', length: 45, nullable: true })
  ipAddress: string;

  /** User agent — mobile/desktop analytics uchun */
  @Column({ type: 'varchar', length: 255, nullable: true })
  userAgent: string;

  @CreateDateColumn()
  createdAt: Date;
}
