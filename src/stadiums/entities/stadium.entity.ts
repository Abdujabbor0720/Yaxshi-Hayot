/**
 * ============================================================================
 * STADIUM ENTITY — Stadion (Geo-Spatial + Advanced Filtering)
 * ============================================================================
 *
 * Phase 10 Refaktor:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  ✅ PostGIS geography(Point, 4326) — geo-spatial qidiruv       │
 * │  ✅ Region/District FK — normalizatsiya qilingan viloyat/tuman │
 * │  ✅ Dimensions — maydon o'lchamlari (kenglik × uzunlik)        │
 * │  ✅ Working Hours — ochilish/yopilish vaqti                    │
 * │  ✅ GrassType enum — sun'iy/tabiiy o't turi                    │
 * │  ✅ Amenities JSONB — dush, yoritish, parking, kiyinish xonasi │
 * │  ✅ Images — stadion rasmlari (string[])                       │
 * │  ✅ GiST spatial index — O(log n) geo-spatial qidiruv          │
 * │  ✅ Keyset pagination indexes saqlab qolindi                   │
 * └─────────────────────────────────────────────────────────────────┘
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  Index,
  JoinColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { Comment } from '../../comments/entities/comment.entity.js';
import { Rating } from '../../ratings/entities/rating.entity.js';
import { TimeSlot } from '../../bookings/entities/time-slot.entity.js';
import { Region } from './region.entity.js';
import { District } from './district.entity.js';
import { Exclude } from 'class-transformer';

// ================================================================
// ENUMS
// ================================================================

/**
 * O't turi — maydon qoplama turi.
 */
export enum GrassType {
  /** Sun'iy o't */
  ARTIFICIAL = 'artificial',
  /** Tabiiy o't */
  NATURAL = 'natural',
  /** Aralash (sun'iy + tabiiy) */
  HYBRID = 'hybrid',
  /** Qoplama yo'q (tuproq/beton) */
  NONE = 'none',
}

/**
 * Stadion qulayliklari — JSONB formatida saqlash.
 * Frontend checkbox/toggle UI uchun.
 */
export interface StadiumAmenities {
  /** Dush xonasi */
  hasShower: boolean;
  /** Kiyinish xonasi */
  hasDressingRoom: boolean;
  /** Yoritish (tungi o'yinlar uchun) */
  hasLighting: boolean;
  /** Avtoturargoh */
  hasParking: boolean;
  /** Kafe/bufet */
  hasCafe: boolean;
  /** Wi-Fi */
  hasWifi: boolean;
  /** Tribuna (tomoshabinlar joyi) */
  hasTribune: boolean;
  /** Inventar (to'p, forma) ijaraga beriladi */
  hasInventory: boolean;
}

/** Default amenities — hamma false */
const DEFAULT_AMENITIES: StadiumAmenities = {
  hasShower: false,
  hasDressingRoom: false,
  hasLighting: false,
  hasParking: false,
  hasCafe: false,
  hasWifi: false,
  hasTribune: false,
  hasInventory: false,
};

@Entity('stadiums')
@Index('idx_stadiums_keyset_rating', ['averageRating', 'createdAt', 'id'])
@Index('idx_stadiums_keyset_price', ['pricePerHour', 'createdAt', 'id'])
@Index('idx_stadiums_region_district', ['regionId', 'districtId'])
@Index('idx_stadiums_active_region', ['isActive', 'regionId'])
export class Stadium {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // ================================================================
  // ASOSIY MA'LUMOTLAR
  // ================================================================

  @Index()
  @Column({ length: 200 })
  name: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ length: 300 })
  address: string;

  /**
   * @deprecated Phase 10 dan boshlab regionId/districtId ishlating.
   * Backward compatibility uchun saqlab qolindi.
   */
  @Index()
  @Column({ type: 'varchar', length: 100, nullable: true })
  city: string;

  /**
   * @deprecated Phase 10 dan boshlab regionId/districtId ishlating.
   * Backward compatibility uchun saqlab qolindi.
   */
  @Column({ type: 'varchar', length: 100, nullable: true })
  district: string;

  // ================================================================
  // NARX VA REYTING
  // ================================================================

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  pricePerHour: number;

  @Column({ type: 'decimal', precision: 2, scale: 1, default: 0 })
  averageRating: number;

  @Column({ type: 'int', default: 0 })
  totalRatings: number;

  // ================================================================
  // GEO-SPATIAL — PostGIS Point
  // ================================================================
  // Migratsiya kerak: ALTER TABLE stadiums ADD COLUMN location geography(Point, 4326);
  // GiST index: CREATE INDEX idx_stadiums_location_gist ON stadiums USING GIST(location);
  // ST_DWithin, ST_DistanceSphere, ST_MakePoint ishlaydi.
  // ================================================================

  @Column({ type: 'decimal', precision: 9, scale: 6, nullable: true })
  latitude: number;

  @Column({ type: 'decimal', precision: 9, scale: 6, nullable: true })
  longitude: number;

  /**
   * PostGIS geography(Point, 4326) — spatial index va geo-spatial so'rovlar uchun.
   *
   * ST_DWithin, ST_DistanceSphere, ST_MakePoint ishlaydi.
   * GiST index: CREATE INDEX idx_stadiums_location_gist ON stadiums USING GIST(location);
   *
   * Latitude + Longitude ustunlari saqlangan (backward compat + response JSON).
   */
  @Exclude()
  @Column({
    type: 'geometry',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
    select: false,
  })
  location: string;

  // ================================================================
  // REGION / DISTRICT (Normalized FK)
  // ================================================================

  @ManyToOne(() => Region, (region) => region.stadiums, {
    nullable: true,
    eager: false,
  })
  @JoinColumn({ name: 'regionId' })
  region: Region;

  @Column({ type: 'int', nullable: true })
  regionId: number;

  @ManyToOne(() => District, (district) => district.stadiums, {
    nullable: true,
    eager: false,
  })
  @JoinColumn({ name: 'districtId' })
  district_rel: District;

  @Column({ type: 'int', nullable: true })
  districtId: number;

  // ================================================================
  // DENORMALIZED REGION/DISTRICT NAMES (JOIN-free search)
  // ================================================================
  // searchVector + LIKE qidiruvda JOIN kerak emas.
  // Stadium create/update da avtomatik to'ldiriladi.
  // ================================================================

  /** Viloyat nomi (denormalizatsiya — JOINsiz qidiruv uchun) */
  @Column({ type: 'varchar', length: 100, nullable: true })
  regionName: string | null;

  /** Tuman nomi (denormalizatsiya — JOINsiz qidiruv uchun) */
  @Column({ type: 'varchar', length: 100, nullable: true })
  districtName: string | null;

  // ================================================================
  // MAYDON O'LCHAMLARI VA ISHI VAQTI
  // ================================================================

  /** Maydon kengligi (metr) — masalan: 25.0 */
  @Column({ type: 'decimal', precision: 5, scale: 1, nullable: true })
  fieldWidth: number;

  /** Maydon uzunligi (metr) — masalan: 45.0 */
  @Column({ type: 'decimal', precision: 5, scale: 1, nullable: true })
  fieldLength: number;

  /** Ochilish vaqti — "06:00" formatida */
  @Column({ type: 'time', nullable: true })
  openTime: string;

  /** Yopilish vaqti — "23:00" formatida */
  @Column({ type: 'time', nullable: true })
  closeTime: string;

  // ================================================================
  // QULAYLIKLAR VA XUSUSIYATLAR
  // ================================================================

  @Column({ default: true })
  isActive: boolean;

  @Column({ type: 'varchar', length: 20, nullable: true })
  contactPhone: string;

  /**
   * @deprecated Phase 10 dan boshlab amenities JSONB ishlating.
   * Backward compatibility uchun saqlab qolindi.
   */
  @Column({ type: 'simple-array', nullable: true })
  facilities: string[];

  /** Maydon sig'imi (o'yinchilar soni) — masalan: 10, 12, 22 */
  @Column({ type: 'int', nullable: true })
  capacity: number;

  /** O't turi */
  @Column({
    type: 'enum',
    enum: GrassType,
    default: GrassType.ARTIFICIAL,
  })
  grassType: GrassType;

  /**
   * Qulayliklar JSONB — dush, parking, yoritish, kiyinish xonasi, inventar.
   * PostgreSQL JSONB — tezkor qidiruv va indekslash.
   */
  @Column({
    type: 'jsonb',
    default: DEFAULT_AMENITIES,
  })
  amenities: StadiumAmenities;

  /** Stadion rasmlari URL lari */
  @Column({ type: 'simple-array', nullable: true })
  images: string[];

  // ================================================================
  // COUNTERS — Redis → PostgreSQL sync (har 5 daqiqada)
  // ================================================================

  @Column({ type: 'int', default: 0 })
  viewsCount: number;

  @Column({ type: 'int', default: 0 })
  uniqueViewsCount: number;

  @Column({ type: 'int', default: 0 })
  callsCount: number;

  // ================================================================
  // FULL-TEXT SEARCH
  // ================================================================

  /**
   * PostgreSQL Full-Text Search vektori.
   * GIN indeks bilan qidiruv 500x tezlashadi.
   * Trigger orqali avtomatik yangilanadi (migratsiya faylida).
   *
   * MUHIM: Bu ustun select'larda odatda qaytarilmaydi (Exclude),
   * faqat ts_query so'rovlarida WHERE shartida ishlatiladi.
   */
  @Exclude()
  @Column({
    type: 'tsvector',
    nullable: true,
    select: false,
  })
  searchVector: string;

  // ================================================================
  // TIMESTAMPS
  // ================================================================

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  // ================================================================
  // RELATIONS
  // ================================================================

  @ManyToOne(() => User, (user) => user.stadiums, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ownerId' })
  owner: User;

  @Column()
  ownerId: string;

  @OneToMany(() => Comment, (comment) => comment.stadium)
  comments: Comment[];

  @OneToMany(() => Rating, (rating) => rating.stadium)
  ratings: Rating[];

  @OneToMany(() => TimeSlot, (timeSlot) => timeSlot.stadium)
  timeSlots: TimeSlot[];
}
