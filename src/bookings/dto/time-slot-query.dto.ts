import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsString } from 'class-validator';
import { PaginationDto } from '../../common/dto/index.js';

export class TimeSlotQueryDto extends PaginationDto {
  @ApiPropertyOptional({
    example: '2026-03-01',
    description: 'Filter by date (YYYY-MM-DD)',
  })
  @IsDateString()
  @IsOptional()
  date?: string;

  @ApiPropertyOptional({
    description: 'Filter by status: available, hold, or booked',
    enum: ['available', 'hold', 'booked'],
  })
  @IsString()
  @IsOptional()
  status?: string;
}
