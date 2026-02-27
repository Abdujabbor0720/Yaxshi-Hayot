/**
 * ============================================================================
 * FAVORITE ENTITY — Sevimli Stadionlar (User ↔ Stadium)
 * ============================================================================
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  PostgreSQL: favorites jadval — composite unique (userId+stadiumId) │
 * │  Redis Set: user:{userId}:favorites — O(1) SISMEMBER tekshirish   │
 * │  Redis HINCRBY: stadium:{id}:saves_count — real-time counter     │
 * └─────────────────────────────────────────────────────────────────┘
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { Stadium } from '../../stadiums/entities/stadium.entity.js';

@Entity('favorites')
@Unique('uq_favorite_user_stadium', ['userId', 'stadiumId'])
@Index('idx_favorite_user', ['userId'])
@Index('idx_favorite_stadium', ['stadiumId'])
@Index('idx_favorite_created', ['userId', 'createdAt'])
export class Favorite {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column()
  userId: string;

  @ManyToOne(() => Stadium, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'stadiumId' })
  stadium: Stadium;

  @Column()
  stadiumId: string;

  @CreateDateColumn()
  createdAt: Date;
}
