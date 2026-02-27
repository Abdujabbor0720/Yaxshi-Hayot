import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { PaginationDto } from '../../common/dto/index.js';

export class SearchDto extends PaginationDto {
  @ApiPropertyOptional({
    description: 'Search query string',
    example: 'champions',
  })
  @IsString()
  @IsNotEmpty()
  q: string;

  @ApiPropertyOptional({
    description: 'Search type: users or stadiums',
    example: 'stadiums',
    enum: ['users', 'stadiums'],
  })
  @IsString()
  @IsOptional()
  type?: 'users' | 'stadiums';
}
