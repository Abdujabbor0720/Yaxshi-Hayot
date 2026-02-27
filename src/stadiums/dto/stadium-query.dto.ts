import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { PaginationDto } from '../../common/dto/index.js';

export class StadiumQueryDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'Filter by city' })
  @IsString()
  @IsOptional()
  city?: string;

  @ApiPropertyOptional({ description: 'Filter by district' })
  @IsString()
  @IsOptional()
  district?: string;

  @ApiPropertyOptional({
    description: 'Sort by: price_asc, price_desc, rating_desc, newest',
    default: 'newest',
  })
  @IsString()
  @IsOptional()
  sortBy?: string;
}
