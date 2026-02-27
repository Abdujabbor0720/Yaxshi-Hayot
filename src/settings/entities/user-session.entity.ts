/**
 * ============================================================================
 * USER SESSION ENTITY — Faol sessiyalar (qurilmalar)
 * ============================================================================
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

@Entity('user_sessions')
@Index('idx_session_user', ['userId'])
@Index('idx_session_token_hash', ['tokenHash'])
@Index('idx_session_expires', ['expiresAt'])
export class UserSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column()
  userId: string;

  /** JWT token hash (SHA-256) — blacklist/invalidation uchun */
  @Column({ type: 'varchar', length: 64 })
  tokenHash: string;

  /** Qurilma nomi (masalan: "iPhone 15 Pro", "Chrome/Windows") */
  @Column({ type: 'varchar', length: 200, nullable: true })
  deviceName: string;

  /** Qurilma turi */
  @Column({ type: 'varchar', length: 50, nullable: true })
  deviceType: string;

  /** IP manzil */
  @Column({ type: 'varchar', length: 45, nullable: true })
  ipAddress: string;

  /** Oxirgi faollik vaqti */
  @Column({ type: 'timestamp', nullable: true })
  lastActiveAt: Date;

  /** Sessiya muddati */
  @Column({ type: 'timestamp' })
  expiresAt: Date;

  /** Sessiya faolmi */
  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
