import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsEnum } from 'class-validator';
import { PaginationDto } from '../../common/dto/index.js';
import { UserRole } from '../../users/entities/user.entity.js';

/** Admin foydalanuvchilar ro'yxati uchun filter */
export class AdminUserQueryDto extends PaginationDto {
  @ApiPropertyOptional({
    description: 'Rolga qarab filter',
    enum: UserRole,
    example: 'user',
  })
  @IsEnum(UserRole)
  @IsOptional()
  role?: UserRole;

  @ApiPropertyOptional({
    description: 'Qidiruv so\'zi (ism, familiya, email, username)',
    example: 'Ali',
  })
  @IsString()
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({
    description: 'Faollik holati: true/false',
    example: 'true',
  })
  @IsOptional()
  isActive?: string;
}

/** Foydalanuvchi rolini o'zgartirish (faqat superadmin) */
export class ChangeRoleDto {
  @ApiPropertyOptional({
    description: 'Yangi rol',
    enum: [UserRole.ADMIN, UserRole.USER],
    example: 'admin',
  })
  @IsEnum(UserRole)
  role: UserRole;
}
