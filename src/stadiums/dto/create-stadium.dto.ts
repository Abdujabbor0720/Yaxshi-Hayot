import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsString,
  IsNumber,
  IsOptional,
  MaxLength,
  Min,
  Max,
  IsArray,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsEnum,
  IsBoolean,
  ValidateNested,
  IsMilitaryTime,
} from 'class-validator';
import { Type } from 'class-transformer';
import { GrassType } from '../entities/stadium.entity.js';

/**
 * Stadion qulayliklari DTO — JSONB amenities uchun.
 */
export class StadiumAmenitiesDto {
  @ApiPropertyOptional({ example: true, description: 'Dush xonasi mavjudmi' })
  @IsBoolean()
  @IsOptional()
  hasShower?: boolean;

  @ApiPropertyOptional({
    example: true,
    description: 'Kiyinish xonasi mavjudmi',
  })
  @IsBoolean()
  @IsOptional()
  hasDressingRoom?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Yoritish mavjudmi' })
  @IsBoolean()
  @IsOptional()
  hasLighting?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Avtoturargoh mavjudmi' })
  @IsBoolean()
  @IsOptional()
  hasParking?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Kafe/bufet mavjudmi' })
  @IsBoolean()
  @IsOptional()
  hasCafe?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Wi-Fi mavjudmi' })
  @IsBoolean()
  @IsOptional()
  hasWifi?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Tribuna mavjudmi' })
  @IsBoolean()
  @IsOptional()
  hasTribune?: boolean;

  @ApiPropertyOptional({
    example: true,
    description: "Inventar (to'p, forma) ijaraga beriladi",
  })
  @IsBoolean()
  @IsOptional()
  hasInventory?: boolean;
}

export class CreateStadiumDto {
  // ================================================================
  // ASOSIY MA'LUMOTLAR
  // ================================================================

  @ApiProperty({ example: 'Champions Arena', description: 'Stadion nomi' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiProperty({
    example: "Professional futbol stadioni — tabiiy o't, dush, yoritish",
    description: 'Batafsil tavsif',
  })
  @IsString()
  @IsNotEmpty()
  description: string;

  @ApiProperty({
    example: "Tashkent, Yunusobod tumani, Ahmad Donish ko'chasi 1",
    description: "To'liq manzil",
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  address: string;

  /**
   * @deprecated Phase 10 dan boshlab regionId/districtId ishlating.
   */
  @ApiPropertyOptional({
    example: 'Tashkent',
    deprecated: true,
    description: 'Shahar (deprecated — regionId ishlating)',
  })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  city?: string;

  /**
   * @deprecated Phase 10 dan boshlab regionId/districtId ishlating.
   */
  @ApiPropertyOptional({
    example: 'Yunusobod',
    deprecated: true,
    description: 'Tuman (deprecated — districtId ishlating)',
  })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  district?: string;

  // ================================================================
  // NARX
  // ================================================================

  @ApiProperty({ example: 200000, description: 'Soatlik narx (UZS)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  pricePerHour: number;

  // ================================================================
  // GEO-SPATIAL KOORDINATALAR
  // ================================================================

  @ApiPropertyOptional({
    example: 41.311081,
    description: 'Kenglik (latitude) — -90..90',
  })
  @Type(() => Number)
  @IsLatitude()
  @IsOptional()
  latitude?: number;

  @ApiPropertyOptional({
    example: 69.240562,
    description: 'Uzunlik (longitude) — -180..180',
  })
  @Type(() => Number)
  @IsLongitude()
  @IsOptional()
  longitude?: number;

  // ================================================================
  // REGION / DISTRICT (Normalized)
  // ================================================================

  @ApiPropertyOptional({
    example: 1,
    description: 'Viloyat ID (regions jadvalidan)',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  regionId?: number;

  @ApiPropertyOptional({
    example: 5,
    description: 'Tuman ID (districts jadvalidan)',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  districtId?: number;

  // ================================================================
  // MAYDON O'LCHAMLARI
  // ================================================================

  @ApiPropertyOptional({ example: 25.0, description: 'Maydon kengligi (metr)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(5)
  @Max(200)
  @IsOptional()
  fieldWidth?: number;

  @ApiPropertyOptional({ example: 45.0, description: 'Maydon uzunligi (metr)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(10)
  @Max(300)
  @IsOptional()
  fieldLength?: number;

  // ================================================================
  // ISH VAQTI
  // ================================================================

  @ApiPropertyOptional({
    example: '06:00',
    description: 'Ochilish vaqti (HH:mm formatida)',
  })
  @IsMilitaryTime()
  @IsOptional()
  openTime?: string;

  @ApiPropertyOptional({
    example: '23:00',
    description: 'Yopilish vaqti (HH:mm formatida)',
  })
  @IsMilitaryTime()
  @IsOptional()
  closeTime?: string;

  // ================================================================
  // QULAYLIKLAR VA XUSUSIYATLAR
  // ================================================================

  @ApiPropertyOptional({
    example: '+998901234567',
    description: 'Aloqa telefon raqami',
  })
  @IsString()
  @IsOptional()
  @MaxLength(20)
  contactPhone?: string;

  /**
   * @deprecated Phase 10 dan boshlab amenities JSONB ishlating.
   */
  @ApiPropertyOptional({
    example: ['parking', 'shower', 'lighting', 'changing_room'],
    deprecated: true,
    description: 'Qulayliklar (deprecated — amenities ishlating)',
  })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  facilities?: string[];

  @ApiPropertyOptional({
    example: 22,
    description: "Maydon sig'imi (o'yinchilar soni)",
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  capacity?: number;

  @ApiPropertyOptional({
    example: GrassType.ARTIFICIAL,
    enum: GrassType,
    description: "O't turi: artificial, natural, hybrid, none",
  })
  @IsEnum(GrassType)
  @IsOptional()
  grassType?: GrassType;

  @ApiPropertyOptional({
    type: StadiumAmenitiesDto,
    description: 'Stadion qulayliklari (JSONB)',
    example: {
      hasShower: true,
      hasDressingRoom: true,
      hasLighting: true,
      hasParking: true,
      hasCafe: false,
      hasWifi: false,
      hasTribune: false,
      hasInventory: true,
    },
  })
  @ValidateNested()
  @Type(() => StadiumAmenitiesDto)
  @IsOptional()
  amenities?: StadiumAmenitiesDto;

  @ApiPropertyOptional({
    example: [
      'https://example.com/stadium1.jpg',
      'https://example.com/stadium2.jpg',
    ],
    description: 'Stadion rasmlari URL lari',
  })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  images?: string[];
}
