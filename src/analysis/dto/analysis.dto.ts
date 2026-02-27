/**
 * ANALYSIS DTOs — Admin tahlil so'rovlari uchun qat'iy typed DTO'lar
 */

import {
  IsOptional,
  IsString,
  IsInt,
  IsUUID,
  IsEnum,
  Min,
  Max,
  MaxLength,
  IsDateString,
  IsArray,
  ArrayMinSize,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { AnalysisSessionStatus } from '../entities/analysis-session.entity.js';
import { AssignmentStatus } from '../entities/analysis-assignment.entity.js';

// ================================================================
// TAHLIL BOSHLASH
// ================================================================

/** Tahlil boshlash so'rovi */
export class StartAnalysisDto {
  @ApiProperty({
    description: 'Tahlil qilinadigan chatlar soni (N)',
    example: 200,
    minimum: 1,
    maximum: 10000,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  totalChats: number;
}

// ================================================================
// SESSIYA RO'YXATI
// ================================================================

/** Sessiyalar ro'yxatini olish uchun query DTO */
export class GetAnalysisSessionsDto {
  @ApiPropertyOptional({
    enum: AnalysisSessionStatus,
    description: 'Holat bo\'yicha filtrlash',
  })
  @IsOptional()
  @IsEnum(AnalysisSessionStatus)
  status?: AnalysisSessionStatus;

  @ApiPropertyOptional({
    description: 'Keyset pagination cursor (ISO date)',
    example: '2026-02-26T06:00:00.000Z',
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

// ================================================================
// ASSIGNMENT BOSHQARUVI
// ================================================================

/** Assignment'larni olish uchun query DTO */
export class GetAssignmentsDto {
  @ApiPropertyOptional({
    enum: AssignmentStatus,
    description: 'Holat bo\'yicha filtrlash',
  })
  @IsOptional()
  @IsEnum(AssignmentStatus)
  status?: AssignmentStatus;

  @ApiPropertyOptional({
    description: 'Keyset pagination cursor (ISO date)',
    example: '2026-02-26T06:00:00.000Z',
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

/** Assignment'ni yakunlash (resolve) */
export class ResolveAssignmentDto {
  @ApiPropertyOptional({
    description: 'Admin izoh — ko\'rib chiqish natijasi',
    example: 'Foydalanuvchiga ogohlantirish yuborildi',
    maxLength: 1000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  adminNote?: string;
}

// ================================================================
// WEBSOCKET EVENT PAYLOADS — Strictly Typed
// ================================================================

/** Tahlil progress eventi — faqat tashabbuskor admin ko'radi */
export interface AnalysisProgressEvent {
  sessionId: string;
  scannedChats: number;
  totalChats: number;
  safeCount: number;
  suspiciousCount: number;
  violationCount: number;
  /** 0-100 foiz */
  progressPercent: number;
}

/** Tahlil yakunlandi eventi */
export interface AnalysisCompleteEvent {
  sessionId: string;
  totalChats: number;
  safeCount: number;
  suspiciousCount: number;
  violationCount: number;
  message: string;
}

/** Admin'ga yangi assignment tayinlandi eventi */
export interface AssignmentNotificationEvent {
  assignmentId: string;
  sessionId: string;
  roomId: string;
  classification: string;
  confidence: number;
  aiReason: string | null;
}

/** Taqsimlash progress eventi */
export interface DistributionProgressEvent {
  sessionId: string;
  totalAssignments: number;
  distributedCount: number;
  onlineAdmins: number;
}
