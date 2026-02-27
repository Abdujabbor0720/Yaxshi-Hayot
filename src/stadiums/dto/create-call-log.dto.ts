import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateCallLogDto {
  @ApiPropertyOptional({
    example: 'mobile',
    description: 'Qo\'ng\'iroq manba turi: mobile, web, app',
  })
  @IsString()
  @IsOptional()
  @MaxLength(50)
  source?: string;
}
