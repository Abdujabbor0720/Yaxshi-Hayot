import { IsUUID, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Bron uchun invoice yaratish */
export class CreateInvoiceDto {
  @ApiProperty({
    description: "Bron ID — to'lov shu bronqa bog'lanadi",
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsUUID()
  bookingId: string;
}

/** Pre-checkout query javob DTO (ichki) */
export class PreCheckoutDto {
  @IsString()
  preCheckoutQueryId: string;

  @IsString()
  invoicePayload: string;

  @IsString()
  currency: string;

  totalAmount: number;

  @IsOptional()
  orderInfo?: Record<string, unknown>;
}

/** Successful payment DTO (ichki) */
export class SuccessfulPaymentDto {
  @IsString()
  currency: string;

  totalAmount: number;

  @IsString()
  invoicePayload: string;

  @IsString()
  telegramPaymentChargeId: string;

  @IsString()
  providerPaymentChargeId: string;

  @IsOptional()
  orderInfo?: Record<string, unknown>;
}

/** Deep link resolve DTO */
export class DeepLinkDto {
  @ApiProperty({
    description: 'Telegram WebApp start_param',
    example: 'stadium_550e8400-e29b-41d4-a716-446655440000',
  })
  @IsString()
  @MaxLength(256)
  startParam: string;
}

/** Share link yaratish DTO */
export class GenerateShareLinkDto {
  @ApiProperty({
    description: 'Link turi',
    example: 'stadium',
    enum: ['stadium', 'booking'],
  })
  @IsString()
  type: 'stadium' | 'booking';

  @ApiProperty({
    description: 'Stadion ID',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsUUID()
  stadiumId: string;

  @ApiPropertyOptional({
    description: 'Bron sanasi (YYYY-MM-DD)',
    example: '2026-04-15',
  })
  @IsOptional()
  @IsString()
  date?: string;
}
