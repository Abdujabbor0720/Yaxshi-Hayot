/**
 * MODERATION DTOs — Admin moderatsiya so'rovlari uchun
 */

import {
  IsOptional,
  IsString,
  IsEnum,
  IsInt,
  Min,
  Max,
  MinLength,
  MaxLength,
  IsDateString,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ModerationStatus } from '../entities/moderation-log.entity.js';

/** Moderatsiya loglarini olish uchun query DTO */
export class GetModerationLogsDto {
  @ApiPropertyOptional({
    enum: ModerationStatus,
    description: "Holat bo'yicha filtrlash",
  })
  @IsOptional()
  @IsEnum(ModerationStatus)
  status?: ModerationStatus;

  @ApiPropertyOptional({
    description: 'Keyset pagination cursor (ISO date)',
    example: '2026-02-25T06:00:00.000Z',
  })
  @IsOptional()
  @IsDateString()
  cursor?: string;

  @ApiPropertyOptional({
    description: 'Sahifa hajmi (default: 20, max: 50)',
    example: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

/** Tasdiqlash (Approve) DTO */
export class ApproveModerationDto {
  @ApiPropertyOptional({
    description: 'Admin izohi (ixtiyoriy)',
    example: "AI to'g'ri aniqlagan, ogohlantirish yuborildi",
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  adminNote?: string;
}

/** Tahrirlash va tasdiqlash (Edit & Approve) DTO */
export class EditApproveModerationDto {
  @ApiProperty({
    description: 'Admin tomonidan tahrirlangan ogohlantirish matni',
    example:
      "Iltimos, boshqa foydalanuvchilarga hurmat bilan munosabatda bo'ling.",
    minLength: 5,
    maxLength: 1000,
  })
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  editedWarning: string;

  @ApiPropertyOptional({
    description: 'Admin izohi (ixtiyoriy)',
    example: 'AI tahlilini aniqlashtirdim',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  adminNote?: string;
}

/** Rad etish (Reject) DTO */
export class RejectModerationDto {
  @ApiPropertyOptional({
    description: 'Rad etish sababi (ixtiyoriy)',
    example: 'False positive — hazil kontekstida',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  adminNote?: string;
}

/** Deep Audit (TIER 2) so'rovi DTO */
export class DeepAuditDto {
  @ApiPropertyOptional({
    description: "Qo'shimcha kontekst — AI tahlili uchun",
    example: 'Bu foydalanuvchi avval ham 3 marta ogohlantirilgan',
    maxLength: 1000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  context?: string;
}
