/**
 * ============================================================================
 * STADIUM SEARCH DTO — Kengaytirilgan Qidiruv (Geo-Spatial + Multi-Criteria)
 * ============================================================================
 *
 * GET /stadiums/search endpoint uchun query parametrlari:
 *
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  📍 Geo-Spatial: lat, lng, radiusKm (PostGIS ST_DWithin)       │
 * │  💰 Narx diapazoni: minPrice, maxPrice                        │
 * │  👥 Sig'im: minCapacity                                       │
 * │  🌿 O't turi: grassType enum                                  │
 * │  🏠 Viloyat/Tuman: regionId, districtId                       │
 * │  🔧 Qulayliklar: hasShower, hasParking, hasLighting, ...      │
 * │  📅 Mavjudlik: date, startTime, endTime (TimeSlot join)       │
 * │  📊 Saralash: sortBy (distance, price, rating, newest)        │
 * │  📄 Sahifalash: page, limit, cursor (keyset)                  │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  IsNumber,
  IsInt,
  IsEnum,
  IsBoolean,
  IsLatitude,
  IsLongitude,
  IsDateString,
  IsMilitaryTime,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PaginationDto } from '../../common/dto/index.js';
import { GrassType } from '../entities/stadium.entity.js';

/**
 * Saralash variantlari — geo-spatial qidiruvda distance ham qo'shiladi.
 */
export enum StadiumSortBy {
  /** Masofa bo'yicha (yaqin → uzoq) — faqat geo-spatial qidiruvda */
  DISTANCE = 'distance',
  /** Narx bo'yicha (arzon → qimmat) */
  PRICE_ASC = 'price_asc',
  /** Narx bo'yicha (qimmat → arzon) */
  PRICE_DESC = 'price_desc',
  /** Reyting bo'yicha (yuqori → past) */
  RATING_DESC = 'rating_desc',
  /** Eng yangi */
  NEWEST = 'newest',
}

export class StadiumSearchDto extends PaginationDto {
  // ================================================================
  // GEO-SPATIAL PARAMETRLAR
  // ================================================================

  @ApiPropertyOptional({
    example: 41.311081,
    description:
      'Markaziy nuqta kengligi (latitude). radiusKm bilan birga ishlatiladi.',
  })
  @Type(() => Number)
  @IsLatitude()
  @IsOptional()
  lat?: number;

  @ApiPropertyOptional({
    example: 69.240562,
    description:
      'Markaziy nuqta uzunligi (longitude). radiusKm bilan birga ishlatiladi.',
  })
  @Type(() => Number)
  @IsLongitude()
  @IsOptional()
  lng?: number;

  @ApiPropertyOptional({
    example: 5,
    description: 'Qidiruv radiusi (km). 1..50 oraliqda. Default: 10 km.',
    minimum: 1,
    maximum: 50,
  })
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(50)
  @IsOptional()
  radiusKm?: number;

  // ================================================================
  // NARX DIAPAZONI
  // ================================================================

  @ApiPropertyOptional({
    example: 100000,
    description: 'Minimal narx (UZS)',
  })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @IsOptional()
  minPrice?: number;

  @ApiPropertyOptional({
    example: 500000,
    description: 'Maksimal narx (UZS)',
  })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @IsOptional()
  maxPrice?: number;

  // ================================================================
  // SIG'IM VA MAYDON
  // ================================================================

  @ApiPropertyOptional({
    example: 10,
    description: "Minimal o'yinchilar sig'imi",
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  minCapacity?: number;

  @ApiPropertyOptional({
    example: GrassType.ARTIFICIAL,
    enum: GrassType,
    description: "O't turi filtri",
  })
  @IsEnum(GrassType)
  @IsOptional()
  grassType?: GrassType;

  // ================================================================
  // VILOYAT / TUMAN
  // ================================================================

  @ApiPropertyOptional({
    example: 1,
    description: "Viloyat ID bo'yicha filtrlash",
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  regionId?: number;

  @ApiPropertyOptional({
    example: 5,
    description: "Tuman ID bo'yicha filtrlash",
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  districtId?: number;

  // ================================================================
  // QULAYLIKLAR FILTRI
  // ================================================================

  @ApiPropertyOptional({ example: true, description: 'Dush xonasi bormi' })
  @Type(() => Boolean)
  @IsBoolean()
  @IsOptional()
  hasShower?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Kiyinish xonasi bormi' })
  @Type(() => Boolean)
  @IsBoolean()
  @IsOptional()
  hasDressingRoom?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Yoritish bormi' })
  @Type(() => Boolean)
  @IsBoolean()
  @IsOptional()
  hasLighting?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Avtoturargoh bormi' })
  @Type(() => Boolean)
  @IsBoolean()
  @IsOptional()
  hasParking?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Inventar bormi' })
  @Type(() => Boolean)
  @IsBoolean()
  @IsOptional()
  hasInventory?: boolean;

  // ================================================================
  // MAVJUDLIK TEKSHIRUVI (TimeSlot join)
  // ================================================================

  @ApiPropertyOptional({
    example: '2025-01-15',
    description: 'Mavjudlik tekshirish sanasi (YYYY-MM-DD)',
  })
  @IsDateString()
  @IsOptional()
  date?: string;

  @ApiPropertyOptional({
    example: '18:00',
    description: 'Boshlanish vaqti (HH:mm) — date bilan birga ishlatiladi',
  })
  @IsMilitaryTime()
  @IsOptional()
  startTime?: string;

  @ApiPropertyOptional({
    example: '20:00',
    description: 'Tugash vaqti (HH:mm) — date bilan birga ishlatiladi',
  })
  @IsMilitaryTime()
  @IsOptional()
  endTime?: string;

  // ================================================================
  // MATN QIDIRUVI
  // ================================================================

  @ApiPropertyOptional({
    example: 'Champions',
    description: "Nomi yoki tavsifi bo'yicha qidiruv",
  })
  @IsString()
  @IsOptional()
  q?: string;

  // ================================================================
  // SARALASH
  // ================================================================

  @ApiPropertyOptional({
    enum: StadiumSortBy,
    default: StadiumSortBy.NEWEST,
    description:
      'Saralash: distance (faqat geo), price_asc, price_desc, rating_desc, newest',
  })
  @IsEnum(StadiumSortBy)
  @IsOptional()
  sortBy?: StadiumSortBy;

  // ================================================================
  // KEYSET PAGINATION (cursor-based)
  // ================================================================

  @ApiPropertyOptional({
    description: 'Keyset cursor — oldingi sahifa oxirgi elementi (Base64)',
  })
  @IsString()
  @IsOptional()
  cursor?: string;
}
