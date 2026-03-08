/**
 * ============================================================================
 * DISTRICT ENTITY — Tumanlar (Region ga tegishli)
 * ============================================================================
 *
 * Maqsad:
 * - Region → District → Stadium ierarxiyasi
 * - Tuman bo'yicha filtrlash uchun normalizatsiya
 * - GET /stadiums/districts/:regionId endpoint uchun lookup
 *
 * Misol: Toshkent shahri → Yunusobod, Chilonzor, Mirzo Ulug'bek, ...
 * ============================================================================
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import { Region } from './region.entity.js';
import { Stadium } from './stadium.entity.js';

@Entity('districts')
@Index('idx_district_region', ['regionId'])
export class District {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 100 })
  slug: string;

  @ManyToOne(() => Region, (region) => region.districts, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'regionId' })
  region: Region;

  @Column()
  regionId: number;

  @OneToMany(() => Stadium, (stadium) => stadium.district_rel)
  stadiums: Stadium[];
}
