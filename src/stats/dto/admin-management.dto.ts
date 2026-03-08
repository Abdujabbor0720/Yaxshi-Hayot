/**
 * ============================================================================
 * ADMIN MANAGEMENT DTO  Superadmin Admin Boshqaruvi (Telegram)
 * ============================================================================
 */

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsString,
  IsOptional,
  IsBoolean,
  MaxLength,
} from 'class-validator';

/**
 * Yangi admin yaratish uchun DTO.
 * Faqat Superadmin ishlatadi.
 * Telegram ID orqali mavjud foydalanuvchini admin qilish.
 */
export class CreateAdminDto {
  @ApiProperty({
    example: '123456789',
    description: 'Admin qilinadigan foydalanuvchining Telegram ID si',
  })
  @IsString()
  @IsNotEmpty()
  telegramId: string;

  @ApiPropertyOptional({
    example: 'Ali',
    description: 'Admin ismi (ixtiyoriy)',
  })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional({
    example: 'Valiyev',
    description: 'Admin familiyasi (ixtiyoriy)',
  })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  lastName?: string;

  @ApiPropertyOptional({
    example: '+998901234567',
    description: 'Telefon raqam',
  })
  @IsString()
  @IsOptional()
  @MaxLength(20)
  phone?: string;
}

/**
 * Admin ma'lumotlarini yangilash uchun DTO.
 * Faqat Superadmin ishlatadi.
 */
export class UpdateAdminDto {
  @ApiPropertyOptional({ example: 'Ali', description: 'Yangi ism' })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional({ example: 'Valiyev', description: 'Yangi familiya' })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  lastName?: string;

  @ApiPropertyOptional({
    example: '+998901234567',
    description: 'Yangi telefon',
  })
  @IsString()
  @IsOptional()
  @MaxLength(20)
  phone?: string;

  @ApiPropertyOptional({
    example: true,
    description: 'Admin faolmi (true=faol, false=bloklangan)',
  })
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

/**
 * Admin funksiyalarini yoqish/o'chirish uchun DTO.
 * Superadmin adminning adminligini o'chirib/yoqib qo'ya oladi.
 *
 * isAdminEnabled = false -> user roli 'user' ga tushadi (admin o'chiriladi)
 * isAdminEnabled = true -> user roli 'admin' ga ko'tariladi
 */
export class ToggleAdminFeatureDto {
  @ApiProperty({
    example: true,
    description:
      "Admin huquqini yoqish (true) yoki o'chirish (false). " +
      "O'chirilganda foydalanuvchi oddiy user bo'ladi, lekin o'chirilMAYDI.",
  })
  @IsBoolean()
  @IsNotEmpty()
  isAdminEnabled: boolean;
}
