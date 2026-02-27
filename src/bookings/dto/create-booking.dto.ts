import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export class CreateBookingDto {
  @ApiProperty({ description: 'Time slot UUID to book' })
  @IsUUID()
  @IsNotEmpty()
  timeSlotId: string;

  @ApiPropertyOptional({ example: 'Need 2 extra balls' })
  @IsString()
  @IsOptional()
  note?: string;
}
