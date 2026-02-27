/**
 * ============================================================================
 * APPLE SIGN IN STRATEGY — ES256 JWT Verification + JWKS Key Rotation
 * ============================================================================
 *
 * Flow:
 * 1. Frontend Apple Sign In SDK → identity_token (ES256 JWT)
 * 2. Backend /auth/apple endpoint'iga identity_token yuboriladi
 * 3. Apple JWKS (https://appleid.apple.com/auth/keys) dan public key olinadi
 * 4. jwks-rsa kutubxonasi orqali ES256 key rotation avtomatik boshqariladi
 * 5. JWT verifikatsiya (iss, aud, exp, sub)
 * 6. PostgreSQL UPSERT → JWT tokens qaytariladi
 *
 * Apple JWKS Key Rotation:
 * - Apple vaqti-vaqti bilan kalitlarini almashtiradi
 * - jwks-rsa caching (10 soat) + rate limiting
 * - kid (Key ID) bo'yicha to'g'ri kalit tanlanadi
 *
 * Xavfsizlik:
 * - ES256 (ECDSA P-256) imzo tekshiruvi
 * - Issuer: https://appleid.apple.com
 * - Audience: APPLE_CLIENT_ID (Bundle ID)
 * - Token muddati (exp) tekshiruvi
 */

import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as jwt from 'jsonwebtoken';
import jwksClient from 'jwks-rsa';

/** Apple identity_token ichidagi payload */
export interface AppleTokenPayload {
  /** Apple user unique identifier */
  sub: string;
  /** Email manzil (birinchi logindan keyin bo'lmasligi mumkin) */
  email?: string;
  /** Email tasdiqlangan yoki yo'q */
  email_verified?: string | boolean;
  /** Issuer — doim https://appleid.apple.com */
  iss: string;
  /** Audience — sizning Bundle ID */
  aud: string;
  /** Expiration time */
  exp: number;
  /** Issued at */
  iat: number;
  /** Real user indicator (0 = cannot determine, 1 = real user, 2 = unknown) */
  real_user_status?: number;
}

@Injectable()
export class AppleAuthService {
  private readonly logger = new Logger(AppleAuthService.name);
  private readonly client: jwksClient.JwksClient;
  private readonly appleClientId: string;

  constructor(private readonly configService: ConfigService) {
    this.appleClientId = this.configService.get<string>('APPLE_CLIENT_ID') || '';

    // JWKS client — Apple public key'larni olish uchun
    // Caching: 10 soat, Rate limiting: 10 so'rov/daqiqa
    this.client = jwksClient({
      jwksUri: 'https://appleid.apple.com/auth/keys',
      cache: true,
      cacheMaxEntries: 5,
      cacheMaxAge: 36_000_000, // 10 soat
      rateLimit: true,
      jwksRequestsPerMinute: 10,
    });
  }

  /**
   * Apple identity_token ni verifikatsiya qilish.
   *
   * 1. JWT header'dan kid (Key ID) olish
   * 2. Apple JWKS endpoint'idan mos public key olish
   * 3. ES256 imzo tekshiruvi
   * 4. iss, aud, exp tekshiruvi
   *
   * @returns Apple foydalanuvchi ma'lumotlari
   * @throws UnauthorizedException — token noto'g'ri yoki muddati tugagan
   */
  async verifyIdentityToken(identityToken: string): Promise<AppleTokenPayload> {
    try {
      // 1. JWT header'dan kid olish (verifikatsiya qilmasdan)
      const decoded = jwt.decode(identityToken, { complete: true });

      if (!decoded || !decoded.header || !decoded.header.kid) {
        throw new UnauthorizedException('Apple token header noto\'g\'ri');
      }

      const kid = decoded.header.kid;

      // 2. Apple JWKS dan mos signing key olish
      const signingKey = await this.client.getSigningKey(kid);
      const publicKey = signingKey.getPublicKey();

      // 3. JWT verifikatsiya — ES256, iss, aud, exp
      const payload = jwt.verify(identityToken, publicKey, {
        algorithms: ['ES256'],
        issuer: 'https://appleid.apple.com',
        audience: this.appleClientId,
      }) as AppleTokenPayload;

      // 4. Qo'shimcha tekshiruvlar
      if (!payload.sub) {
        throw new UnauthorizedException('Apple token sub (user ID) topilmadi');
      }

      this.logger.debug(
        `✅ Apple token verifikatsiya qilindi: sub=${payload.sub.slice(0, 8)}...`,
      );

      return payload;
    } catch (error: any) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      if (error.name === 'TokenExpiredError') {
        throw new UnauthorizedException('Apple identity_token muddati tugagan');
      }

      if (error.name === 'JsonWebTokenError') {
        throw new UnauthorizedException(
          `Apple token verifikatsiya xatosi: ${error.message}`,
        );
      }

      this.logger.error(`Apple auth xatolik: ${error.message}`);
      throw new UnauthorizedException('Apple autentifikatsiya xatosi');
    }
  }
}
