/**
 * ============================================================================
 * ADMIN AUTH DTOs — Login, Register, Update
 * ============================================================================
 */

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsNotEmpty,
  MinLength,
  MaxLength,
  IsEnum,
  IsOptional,
  IsArray,
  IsUUID,
  Matches,
} from 'class-validator';
import { AdminRole } from '../entities/admin.entity.js';

// ================================================================
// LOGIN
// ================================================================

/** Admin login so'rovi */
export class AdminLoginDto {
  @ApiProperty({
    description: 'Admin username',
    example: 'admin',
    minLength: 3,
    maxLength: 50,
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(50)
  username: string;

  @ApiProperty({
    description: 'Admin paroli',
    example: 'SecurePass123!',
    minLength: 8,
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  password: string;
}

// ================================================================
// REGISTER (faqat Superadmin)
// ================================================================

/** Yangi admin yaratish (faqat ROLE_SUPERADMIN) */
export class AdminRegisterDto {
  @ApiProperty({
    description: 'Unique username (3-50 belgi, faqat harf, raqam, _ )',
    example: 'manager_ali',
    minLength: 3,
    maxLength: 50,
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(50)
  @Matches(/^[a-zA-Z0-9_]+$/, {
    message: "Username faqat harf, raqam va _ dan iborat bo'lishi kerak",
  })
  username: string;

  @ApiProperty({
    description: 'Parol (kamida 8 belgi, katta harf, raqam va maxsus belgi)',
    example: 'SecurePass123!',
    minLength: 8,
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#$%^&*])/, {
    message:
      "Parol kamida 1 ta katta harf, 1 ta raqam va 1 ta maxsus belgi (!@#$%^&*) bo'lishi kerak",
  })
  password: string;

  @ApiProperty({
    description: "Admin nomi (ko'rsatiladigan ism)",
    example: 'Ali Valiyev',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  displayName: string;

  @ApiPropertyOptional({
    description: 'Admin roli',
    enum: AdminRole,
    default: AdminRole.ROLE_MANAGER,
  })
  @IsEnum(AdminRole)
  @IsOptional()
  role?: AdminRole;

  @ApiPropertyOptional({
    description: "Boshqara oladigan stadion ID'lari (ROLE_MANAGER uchun)",
    example: ['uuid-1', 'uuid-2'],
    type: [String],
  })
  @IsArray()
  @IsUUID('4', { each: true })
  @IsOptional()
  managedStadiumIds?: string[];
}

// ================================================================
// UPDATE
// ================================================================

/** Admin ma'lumotlarini yangilash */
export class AdminUpdateDto {
  @ApiPropertyOptional({
    description: 'Admin nomi',
    example: 'Ali Valiyev',
  })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  displayName?: string;

  @ApiPropertyOptional({
    description: 'Yangi parol (kamida 8 belgi)',
    minLength: 8,
  })
  @IsString()
  @IsOptional()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#$%^&*])/, {
    message:
      "Parol kamida 1 ta katta harf, 1 ta raqam va 1 ta maxsus belgi bo'lishi kerak",
  })
  password?: string;

  @ApiPropertyOptional({
    description: 'Admin roli',
    enum: AdminRole,
  })
  @IsEnum(AdminRole)
  @IsOptional()
  role?: AdminRole;

  @ApiPropertyOptional({
    description: "Boshqara oladigan stadion ID'lari",
    type: [String],
  })
  @IsArray()
  @IsUUID('4', { each: true })
  @IsOptional()
  managedStadiumIds?: string[];

  @ApiPropertyOptional({
    description: 'Faollik holati',
    example: true,
  })
  @IsOptional()
  isActive?: boolean;
}
