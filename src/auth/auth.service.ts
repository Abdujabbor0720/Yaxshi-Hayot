/**
 * ============================================================================
 * AUTH SERVICE  Telegram WebApp Autentifikatsiya
 * ============================================================================
 *
 * Eski login/register/password/OTP/Google/Apple logikasi TO'LIQ OLIB TASHLANDI.
 *
 * Yangi oqim:
 * 1. Frontend  POST /api/v1/auth/telegram-sync { initData }
 * 2. TelegramAuthService  HMAC-SHA256 validatsiya + Redis kesh
 * 3. AuthService  User sync (upsert by telegramId)
 * 4. AuthService  JWT access + refresh tokenlar
 *
 * Qolgan funksiyalar:
 * - refreshTokens()  access tokenni yangilash
 * - logout() / logoutAll()  refresh tokenlarni bekor qilish
 * - cleanupExpiredTokens()  cron orqali eski tokenlarni tozalash
 */

import {
  Injectable,
  UnauthorizedException,
  Logger,
  Inject,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { createHash } from 'crypto';
import { User } from '../users/entities/user.entity.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { RefreshTokenDto } from './dto/index.js';
import { JwtPayload } from './interfaces/jwt-payload.interface.js';
import {
  TelegramAuthService,
  TelegramUser,
} from './strategies/telegram-auth.service.js';
import { StatsService } from '../stats/stats.service.js';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  /** Redis prefix — refresh token rotation tracking */
  private static readonly RT_REDIS_PREFIX = 'rt:';
  /** Refresh token Redis TTL: 7 kun (ms) */
  private static readonly RT_REDIS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly telegramAuthService: TelegramAuthService,
    private readonly statsService: StatsService,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) {}

  // ==================== TELEGRAM SYNC ====================

  /**
   * Telegram WebApp initData orqali autentifikatsiya.
   *
   * 1. TelegramAuthService  HMAC-SHA256 validatsiya (Redis kesh)
   * 2. PostgreSQL UPSERT  telegramId bo'yicha foydalanuvchi yaratish/yangilash
   * 3. JWT access + refresh tokenlar qaytarish
   */
  async telegramSync(initData: string, userAgent?: string, ipAddress?: string) {
    // 1. InitData validatsiya (HMAC-SHA256 + Redis kesh)
    const { user: tgUser } =
      await this.telegramAuthService.validateInitData(initData);

    // 2. PostgreSQL  foydalanuvchini topish yoki yaratish
    const { user, isNewUser } = await this.upsertTelegramUser(tgUser);

    // 3. JWT tokenlar
    const tokens = await this.generateTokens(user, userAgent, ipAddress);

    this.logger.log(
      `Telegram sync: ${user.firstName} (tgId=${tgUser.id}, uuid=${user.id.slice(0, 8)}..., new=${isNewUser})`,
    );

    return {
      user: this.sanitizeUser(user),
      ...tokens,
      isNewUser,
    };
  }

  // ==================== TELEGRAM USER UPSERT ====================

  private async upsertTelegramUser(
    tgUser: TelegramUser,
  ): Promise<{ user: User; isNewUser: boolean }> {
    const telegramId = String(tgUser.id);

    let user = await this.userRepository.findOne({
      where: { telegramId },
    });

    if (user) {
      let changed = false;

      if (tgUser.first_name && user.firstName !== tgUser.first_name) {
        user.firstName = tgUser.first_name;
        changed = true;
      }
      if (
        tgUser.last_name !== undefined &&
        user.lastName !== (tgUser.last_name || '')
      ) {
        user.lastName = tgUser.last_name || '';
        changed = true;
      }
      if (tgUser.username && user.username !== tgUser.username) {
        const usernameExists = await this.userRepository.findOne({
          where: { username: tgUser.username },
        });
        if (!usernameExists || usernameExists.id === user.id) {
          user.username = tgUser.username;
          changed = true;
        }
      }
      if (tgUser.photo_url && user.avatarUrl !== tgUser.photo_url) {
        user.avatarUrl = tgUser.photo_url;
        changed = true;
      }

      if (changed) {
        user = await this.userRepository.save(user);
      }

      return { user, isNewUser: false };
    }

    // Yangi foydalanuvchi yaratish
    const newUser = this.userRepository.create({
      telegramId,
      firstName: tgUser.first_name || 'Telegram',
      lastName: tgUser.last_name || 'User',
      username: tgUser.username || null,
      email: null,
      avatarUrl: tgUser.photo_url || null,
      isActive: true,
    });

    if (newUser.username) {
      const usernameExists = await this.userRepository.findOne({
        where: { username: newUser.username },
      });
      if (usernameExists) {
        newUser.username = null as any;
      }
    }

    const savedUser = await this.userRepository.save(newUser);
    this.statsService.incrTodayNewUsers().catch(() => {});

    this.logger.log(
      `Yangi Telegram foydalanuvchi: ${savedUser.firstName} (tgId=${telegramId})`,
    );

    return { user: savedUser, isNewUser: true };
  }

  // ==================== REFRESH TOKEN ====================

  // ==================== REFRESH TOKEN (Rotation + Redis) ====================

  /**
   * Refresh Token Rotation:
   * 1. Eski refresh token tekshiriladi (JWT + DB + Redis)
   * 2. Eski token darhol bekor qilinadi (DB + Redis)
   * 3. Yangi access + refresh tokenlar yaratiladi
   *
   * Reuse Detection:
   * Agar BEKOR QILINGAN token qayta ishlatilsa →
   * bu foydalanuvchining BARCHA refresh tokenlari bekor qilinadi (family rotation).
   * Bu token o'g'irlash holatini aniqlash uchun.
   */
  async refreshTokens(refreshTokenDto: RefreshTokenDto) {
    const { refreshToken } = refreshTokenDto;
    const tokenHash = this.hashToken(refreshToken);

    let payload: JwtPayload;
    try {
      payload = this.jwtService.verify<JwtPayload>(refreshToken, {
        secret: this.configService.get<string>('jwt.refreshSecret'),
      });
    } catch {
      throw new UnauthorizedException(
        'Refresh token yaroqsiz yoki muddati tugagan',
      );
    }

    if (payload.type !== 'refresh') {
      throw new UnauthorizedException("Token turi noto'g'ri");
    }

    // ── Redis reuse detection ──────────────────────────────────
    const redisKey = `${AuthService.RT_REDIS_PREFIX}${tokenHash}`;
    const redisStatus = await this.cacheManager.get<string>(redisKey);

    if (redisStatus === 'revoked') {
      // TOKEN REUSE DETECTED — o'g'irlangan token!
      // Bu foydalanuvchining BARCHA tokenlarini bekor qilish
      this.logger.error(
        `🚨 REFRESH TOKEN REUSE DETECTED! userId=${payload.sub} — Barcha tokenlar bekor qilinmoqda`,
      );
      await this.refreshTokenRepository.update(
        { userId: payload.sub, isRevoked: false },
        { isRevoked: true },
      );
      // Redis'dagi barcha tokenlarni ham tozalash
      throw new UnauthorizedException(
        'Xavfsizlik xatosi: token qayta ishlatish aniqlandi. Barcha sessiyalar bekor qilindi.',
      );
    }

    // ── DB tekshiruvi ──────────────────────────────────────────
    const storedToken = await this.refreshTokenRepository.findOne({
      where: { token: refreshToken, isRevoked: false },
      relations: ['user'],
    });

    if (!storedToken) {
      throw new UnauthorizedException(
        'Refresh token topilmadi yoki bekor qilingan',
      );
    }

    if (new Date() > storedToken.expiresAt) {
      await this.refreshTokenRepository.update(storedToken.id, {
        isRevoked: true,
      });
      throw new UnauthorizedException('Refresh token muddati tugagan');
    }

    // ── Eski tokenni DARHOL bekor qilish (Rotation) ───────────
    await this.refreshTokenRepository.update(storedToken.id, {
      isRevoked: true,
    });

    // Redis'da "revoked" deb belgilash — reuse detection uchun
    await this.cacheManager.set(
      redisKey,
      'revoked',
      AuthService.RT_REDIS_TTL_MS,
    );

    const user = storedToken.user;
    if (!user.isActive) {
      throw new UnauthorizedException("Hisob o'chirilgan");
    }

    // ── Yangi token juftligi yaratish ──────────────────────────
    const tokens = await this.generateTokens(user);

    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }

  // ==================== LOGOUT ====================

  async logout(refreshToken: string) {
    const storedToken = await this.refreshTokenRepository.findOne({
      where: { token: refreshToken },
    });

    if (storedToken) {
      await this.refreshTokenRepository.update(storedToken.id, {
        isRevoked: true,
      });
      // Redis'da revoked deb belgilash
      const tokenHash = this.hashToken(refreshToken);
      await this.cacheManager.set(
        `${AuthService.RT_REDIS_PREFIX}${tokenHash}`,
        'revoked',
        AuthService.RT_REDIS_TTL_MS,
      );
    }

    return { message: 'Tizimdan muvaffaqiyatli chiqdingiz' };
  }

  async logoutAll(userId: string) {
    await this.refreshTokenRepository.update(
      { userId, isRevoked: false },
      { isRevoked: true },
    );

    return { message: 'Barcha qurilmalardan muvaffaqiyatli chiqdingiz' };
  }

  // ==================== TOKEN GENERATION ====================

  private async generateTokens(
    user: User,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const accessPayload: JwtPayload = {
      sub: user.id,
      telegramId: user.telegramId || '',
      role: user.role,
      type: 'access',
    };

    const refreshPayload: JwtPayload = {
      sub: user.id,
      telegramId: user.telegramId || '',
      role: user.role,
      type: 'refresh',
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessPayload as any, {
        secret: this.configService.get<string>('jwt.accessSecret'),
        expiresIn: this.configService.get<string>('jwt.accessExpiresIn') as any,
      }),
      this.jwtService.signAsync(refreshPayload as any, {
        secret: this.configService.get<string>('jwt.refreshSecret'),
        expiresIn: this.configService.get<string>(
          'jwt.refreshExpiresIn',
        ) as any,
      }),
    ]);

    const refreshExpiresIn =
      this.configService.get<string>('jwt.refreshExpiresIn') || '7d';
    const days = parseInt(refreshExpiresIn.replace('d', ''), 10) || 7;
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + days);

    const refreshTokenEntity = this.refreshTokenRepository.create({
      token: refreshToken,
      userId: user.id,
      expiresAt,
      userAgent: userAgent || '',
      ipAddress: ipAddress || '',
    } as Partial<RefreshToken>);

    await this.refreshTokenRepository.save(refreshTokenEntity);

    // Redis'da yangi tokenni ro'yxatga olish (rotation tracking)
    const tokenHash = this.hashToken(refreshToken);
    await this.cacheManager.set(
      `${AuthService.RT_REDIS_PREFIX}${tokenHash}`,
      'active',
      AuthService.RT_REDIS_TTL_MS,
    );

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresIn: this.configService.get<string>(
        'jwt.accessExpiresIn',
      ),
      refreshTokenExpiresIn: this.configService.get<string>(
        'jwt.refreshExpiresIn',
      ),
    };
  }

  // ==================== HELPERS ====================

  /**
   * SHA-256 hash — refresh token fingerprint.
   * To'liq tokenni Redis key sifatida saqlash xavfli.
   */
  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex').slice(0, 48);
  }

  private sanitizeUser(user: User) {
    return {
      id: user.id,
      telegramId: user.telegramId,
      firstName: user.firstName,
      lastName: user.lastName,
      username: user.username,
      email: user.email,
      phone: user.phone,
      role: user.role,
      avatarUrl: user.avatarUrl,
      isActive: user.isActive,
      createdAt: user.createdAt,
    };
  }

  async cleanupExpiredTokens() {
    const result = await this.refreshTokenRepository.delete([
      { isRevoked: true },
      { expiresAt: LessThan(new Date()) },
    ]);
    this.logger.log(`${result.affected} ta muddati tugagan token tozalandi`);
  }
}
