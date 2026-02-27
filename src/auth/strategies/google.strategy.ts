/**
 * ============================================================================
 * GOOGLE OAUTH2 STRATEGY — Passport.js + Google Token Verification
 * ============================================================================
 *
 * Frontend Google Sign-In SDK → id_token → Backend verifikatsiya.
 *
 * Flow:
 * 1. Frontend Google SDK orqali id_token oladi
 * 2. Backend /auth/google endpoint'iga id_token yuboriladi
 * 3. Google OAuth2Client orqali token verifikatsiya qilinadi
 * 4. PostgreSQL UPSERT: ON CONFLICT(email) DO UPDATE
 * 5. JWT access + refresh tokenlar qaytariladi
 *
 * Xavfsizlik:
 * - id_token audience tekshiruvi (GOOGLE_CLIENT_ID bilan)
 * - Token muddati (exp) avtomatik tekshiriladi
 * - email_verified faqat true bo'lsa qabul qilinadi
 */

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-google-oauth20';

/**
 * Google OAuth2 Strategy — Passport.js orqali ro'yxatdan o'tgan.
 *
 * BU STRATEGY to'g'ridan-to'g'ri ishlatilmaydi!
 * Biz id_token verification'ni AuthService ichida qilamiz.
 * Bu strategy faqat Passport module uchun ro'yxatdan o'tishi kerak.
 */
@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
  private readonly logger = new Logger(GoogleStrategy.name);

  constructor(private readonly configService: ConfigService) {
    const clientID = configService.get<string>('GOOGLE_CLIENT_ID') || 'not-configured';
    const clientSecret = configService.get<string>('GOOGLE_CLIENT_SECRET') || 'not-configured';
    const callbackURL = configService.get<string>('GOOGLE_CALLBACK_URL') || 'http://localhost:3000/api/v1/auth/google/callback';

    super({
      clientID,
      clientSecret,
      callbackURL,
      scope: ['email', 'profile'],
    });
  }

  /**
   * Google OAuth callback validatsiyasi.
   * Mobile oqimda bu ishlatilmaydi — biz id_token verificatsiya qilamiz.
   */
  async validate(
    accessToken: string,
    refreshToken: string,
    profile: any,
  ): Promise<any> {
    const { id, emails, name, photos } = profile;

    return {
      providerId: id,
      email: emails?.[0]?.value,
      firstName: name?.givenName || '',
      lastName: name?.familyName || '',
      avatarUrl: photos?.[0]?.value || null,
    };
  }
}
