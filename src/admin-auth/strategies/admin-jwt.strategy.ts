/**
 * ============================================================================
 * ADMIN JWT STRATEGY — Passport "admin-jwt" (User JWT dan ALOHIDA)
 * ============================================================================
 *
 * User JwtStrategy "jwt" nomi bilan ro'yxatdan o'tgan.
 * Admin JwtStrategy "admin-jwt" nomi bilan — ALOHIDA token validatsiya.
 *
 * Farqi:
 * - User JWT: sub = user.id, table = users
 * - Admin JWT: sub = admin.id, table = admins, type = "admin_access"
 *
 * Secret: ADMIN_JWT_SECRET — User JWT_ACCESS_SECRET dan BOSHQA!
 * Agar bir xil secret ishlatilsa, user token bilan admin endpoint'ga
 * kirish mumkin bo'lib qoladi → Security Breach.
 */

import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Repository } from 'typeorm';
import { Admin } from '../entities/admin.entity.js';

/** Admin JWT Payload */
export interface AdminJwtPayload {
  /** Admin UUID */
  sub: string;
  /** Admin username */
  username: string;
  /** Admin roli: ROLE_SUPERADMIN | ROLE_MANAGER */
  role: string;
  /** Token turi — faqat admin_access qabul qilinadi */
  type: 'admin_access';
}

@Injectable()
export class AdminJwtStrategy extends PassportStrategy(Strategy, 'admin-jwt') {
  constructor(
    configService: ConfigService,
    @InjectRepository(Admin)
    private readonly adminRepository: Repository<Admin>,
  ) {
    const secret = configService.get<string>('ADMIN_JWT_SECRET');
    if (!secret) {
      throw new Error(
        'ADMIN_JWT_SECRET is not configured! ' +
          "Admin va User JWT secret BOSHQA bo'lishi SHART.",
      );
    }

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  /**
   * JWT payload validatsiya — har bir admin-guarded request'da chaqiriladi.
   * request.user ga Admin entity yoziladi.
   */
  async validate(payload: AdminJwtPayload): Promise<Admin> {
    // Token turi tekshiruvi — user token admin endpoint'ga kira olmasligi uchun
    if (payload.type !== 'admin_access') {
      throw new UnauthorizedException(
        'Yaroqsiz token turi. Admin token talab qilinadi.',
      );
    }

    const admin = await this.adminRepository.findOne({
      where: { id: payload.sub, isActive: true },
    });

    if (!admin) {
      throw new UnauthorizedException('Admin topilmadi yoki nofaol');
    }

    if (admin.isLocked()) {
      throw new UnauthorizedException(
        "Account vaqtincha qulflangan. Keyinroq urinib ko'ring.",
      );
    }

    return admin;
  }
}
