import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsEnum, IsBoolean, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AppLanguage, AppTheme } from '../entities/user-settings.entity.js';

export class UpdateNotificationsDto {
  @ApiPropertyOptional({ example: true, description: 'Push bildirishnomalar' })
  @IsBoolean()
  @IsOptional()
  pushEnabled?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Email bildirishnomalar' })
  @IsBoolean()
  @IsOptional()
  emailEnabled?: boolean;

  @ApiPropertyOptional({
    example: true,
    description: "Bron holati o'zgarganda",
  })
  @IsBoolean()
  @IsOptional()
  bookingUpdates?: boolean;

  @ApiPropertyOptional({
    example: true,
    description: 'Stadion faoliyati (izoh/baho) — egasi uchun',
  })
  @IsBoolean()
  @IsOptional()
  stadiumActivity?: boolean;

  @ApiPropertyOptional({
    example: false,
    description: 'Promosyonlar va takliflar',
  })
  @IsBoolean()
  @IsOptional()
  promotions?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Chat xabarlari' })
  @IsBoolean()
  @IsOptional()
  chatMessages?: boolean;
}

export class UpdateSettingsDto {
  @ApiPropertyOptional({
    enum: AppLanguage,
    example: AppLanguage.UZ,
    description: 'Ilova tili: uz, ru, en',
  })
  @IsEnum(AppLanguage)
  @IsOptional()
  language?: AppLanguage;

  @ApiPropertyOptional({
    enum: AppTheme,
    example: AppTheme.SYSTEM,
    description: 'Tema: light, dark, system',
  })
  @IsEnum(AppTheme)
  @IsOptional()
  theme?: AppTheme;

  @ApiPropertyOptional({
    type: UpdateNotificationsDto,
    description: 'Bildirishnoma sozlamalari',
  })
  @ValidateNested()
  @Type(() => UpdateNotificationsDto)
  @IsOptional()
  notifications?: UpdateNotificationsDto;
}
