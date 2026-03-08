/**
 * Booking Qaror DTOs — Stadion egasi va Admin uchun
 * Accept/Reject so'rovlari validatsiyasi.
 */

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Bronni tasdiqlash (Accept) DTO */
export class AcceptBookingDto {
  @ApiPropertyOptional({
    description: 'Tasdiqlash izohi (ixtiyoriy)',
    example: "Xush kelibsiz! Stadion tayyor bo'ladi.",
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

/** Bronni rad etish (Reject) DTO */
export class RejectBookingDto {
  @ApiProperty({
    description: 'Rad etish sababi (majburiy)',
    example: "Bu vaqtda stadion ta'mirda bo'ladi.",
    minLength: 5,
    maxLength: 500,
  })
  @IsNotEmpty({ message: 'Rad etish sababi majburiy' })
  @IsString()
  @MinLength(5, { message: "Sabab kamida 5 ta belgidan iborat bo'lishi kerak" })
  @MaxLength(500)
  reason: string;
}
