/**
 * ============================================================================
 * REGION ENTITY — O'zbekiston Viloyatlari (Normalized Lookup)
 * ============================================================================
 *
 * Maqsad:
 * - Shahar/viloyat ma'lumotlarini normalizatsiya qilish (varchar o'rniga FK)
 * - Geo-spatial qidiruvda filtrlash uchun
 * - Admin panel → dropdown/select uchun lookup jadval
 *
 * O'zbekiston viloyatlari:
 * Toshkent shahri, Toshkent, Andijon, Buxoro, Farg'ona, Jizzax,
 * Namangan, Navoiy, Qashqadaryo, Samarqand, Sirdaryo, Surxondaryo,
 * Xorazm, Qoraqalpog'iston Respublikasi
 * ============================================================================
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToMany,
  Index,
} from 'typeorm';
import { District } from './district.entity.js';
import { Stadium } from './stadium.entity.js';

@Entity('regions')
export class Region {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 100 })
  name: string;

  /** Lotin alifbosidagi slug (URL-safe) */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 100 })
  slug: string;

  /** Viloyat markazi koordinatalari — latitude */
  @Column({ type: 'decimal', precision: 9, scale: 6, nullable: true })
  centerLatitude: number;

  /** Viloyat markazi koordinatalari — longitude */
  @Column({ type: 'decimal', precision: 9, scale: 6, nullable: true })
  centerLongitude: number;

  @OneToMany(() => District, (district) => district.region)
  districts: District[];

  @OneToMany(() => Stadium, (stadium) => stadium.region)
  stadiums: Stadium[];
}
