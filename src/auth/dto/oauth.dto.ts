/**
 * ============================================================================
 * OAUTH DTOs — Google va Apple OAuth2 autentifikatsiya
 * ============================================================================
 *
 * Google: Frontend'dan olingan idToken (Google Sign-In SDK)
 * Apple:  Frontend'dan olingan identityToken (Sign in with Apple SDK)
 *
 * Backend har ikki holatda token'ni verifikatsiya qiladi va
 * PostgreSQL upsert (ON CONFLICT email DO UPDATE) orqali
 * foydalanuvchini yaratadi yoki yangilaydi.
 */

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsOptional, MaxLength } from 'class-validator';

// ================================================================
// GOOGLE AUTH
// ================================================================

/** Google OAuth2 — id_token bilan autentifikatsiya */
export class GoogleAuthDto {
  @ApiProperty({
    description: 'Google Sign-In SDK dan olingan id_token (JWT)',
    example: 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...',
  })
  @IsString()
  @IsNotEmpty({ message: 'Google id_token majburiy' })
  idToken: string;
}

// ================================================================
// APPLE AUTH
// ================================================================

/** Apple Sign In — identity_token bilan autentifikatsiya (ES256 JWT) */
export class AppleAuthDto {
  @ApiProperty({
    description: 'Apple Sign In SDK dan olingan identity_token (ES256 JWT)',
    example: 'eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9...',
  })
  @IsString()
  @IsNotEmpty({ message: 'Apple identity_token majburiy' })
  identityToken: string;

  @ApiPropertyOptional({
    description:
      'Apple faqat birinchi autentifikatsiyada firstName qaytaradi. ' +
      'Client saqlab, keyingi so\'rovlarda yuborishi kerak.',
    example: 'Ali',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional({
    description: 'Apple birinchi autentifikatsiyada lastName qaytaradi.',
    example: 'Valiyev',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lastName?: string;
}
