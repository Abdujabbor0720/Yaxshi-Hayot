import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  IsPhoneNumber,
} from 'class-validator';

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Ali' })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional({ example: 'Valiyev' })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  lastName?: string;

  @ApiPropertyOptional({ example: '+998901234567' })
  @IsPhoneNumber()
  @IsOptional()
  phone?: string;
}

export class UpdateUsernameDto {
  @ApiPropertyOptional({
    example: 'ali_valiyev',
    description:
      'Username must be 5-32 characters, start with a letter, contain only lowercase letters, numbers, and underscores. Cannot end with underscore or have consecutive underscores.',
  })
  @IsString()
  @MinLength(5)
  @MaxLength(32)
  @Matches(/^[a-z][a-z0-9_]*[a-z0-9]$/, {
    message:
      'Username must start with a letter, end with a letter or number, and contain only lowercase letters, numbers, and underscores',
  })
  @Matches(/^(?!.*__).+$/, {
    message: 'Username cannot contain consecutive underscores',
  })
  username: string;
}
