/**
 * ============================================================================
 * NEARBY STADIUMS DTO — Yaqin Atrofdagi Stadionlar
 * ============================================================================
 *
 * GET /stadiums/nearby — foydalanuvchi GPS koordinatalari asosida
 * eng yaqin stadionlarni topish.
 *
 * PostGIS ST_DistanceSphere → masofa hisoblash (metrda).
 * Redis GEOADD/GEORADIUS → kesh qatlami (tezkorroq).
 */

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsInt,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';

export class NearbyStadiumsDto {
  @ApiProperty({
    example: 41.311081,
    description: 'Foydalanuvchi joriy koordinatasi — latitude',
  })
  @Type(() => Number)
  @IsLatitude()
  lat: number;

  @ApiProperty({
    example: 69.240562,
    description: 'Foydalanuvchi joriy koordinatasi — longitude',
  })
  @Type(() => Number)
  @IsLongitude()
  lng: number;

  @ApiPropertyOptional({
    example: 5,
    description: 'Qidiruv radiusi (km). Default: 10 km. Max: 50 km.',
    minimum: 1,
    maximum: 50,
    default: 10,
  })
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(50)
  @IsOptional()
  radiusKm?: number;

  @ApiPropertyOptional({
    example: 20,
    description: 'Qaytariladigan natijalar soni. Default: 20. Max: 50.',
    minimum: 1,
    maximum: 50,
    default: 20,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  @IsOptional()
  limit?: number;
}

/**
 * Nearby natija — masofa ma'lumoti bilan.
 */
export interface NearbyStadiumResult {
  /** Stadion ma'lumotlari */
  stadium: Record<string, any>;
  /** Masofa (metrda) */
  distanceMeters: number;
  /** Masofa (km da, 1 kasr) */
  distanceKm: number;
}
