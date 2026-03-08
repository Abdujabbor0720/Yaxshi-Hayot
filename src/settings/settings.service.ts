/**
 * ============================================================================
 * SETTINGS SERVICE — User Settings, Sessions, JWT Blacklist
 * ============================================================================
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  UserSettings: language, theme, notifications (JSONB)          │
 * │  UserSession: active sessions/devices, lastActiveAt tracking   │
 * │  JWT Blacklist: Redis SET jwt:blacklist:{hash} with TTL        │
 * │    → Instant logout across all devices                         │
 * │    → JwtStrategy checks blacklist before granting access       │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { Injectable, Inject, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Cron, CronExpression } from '@nestjs/schedule';
import * as crypto from 'crypto';
import { UserSettings, AppLanguage } from './entities/user-settings.entity.js';
import { UserSession } from './entities/user-session.entity.js';
import { UpdateSettingsDto } from './dto/index.js';

/** Redis key — JWT blacklist */
const blacklistKey = (tokenHash: string) => `jwt:blacklist:${tokenHash}`;

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    @InjectRepository(UserSettings)
    private readonly settingsRepository: Repository<UserSettings>,
    @InjectRepository(UserSession)
    private readonly sessionRepository: Repository<UserSession>,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) {}

  // ================================================================
  // USER SETTINGS
  // ================================================================

  /**
   * Foydalanuvchi sozlamalarini olish (mavjud bo'lmasa yaratish).
   */
  async getSettings(userId: string): Promise<UserSettings> {
    let settings = await this.settingsRepository.findOne({
      where: { userId },
    });

    if (!settings) {
      settings = this.settingsRepository.create({ userId });
      settings = await this.settingsRepository.save(settings);
    }

    return settings;
  }

  /**
   * Sozlamalarni yangilash (partial update).
   */
  async updateSettings(
    userId: string,
    dto: UpdateSettingsDto,
  ): Promise<UserSettings> {
    let settings = await this.getSettings(userId);

    if (dto.language !== undefined) {
      settings.language = dto.language;
    }
    if (dto.theme !== undefined) {
      settings.theme = dto.theme;
    }
    if (dto.notifications) {
      settings.notifications = {
        ...settings.notifications,
        ...dto.notifications,
      };
    }

    settings = await this.settingsRepository.save(settings);

    // Keshni yangilash
    try {
      await this.cacheManager.set(
        `settings:${userId}`,
        settings,
        15 * 60 * 1000,
      );
    } catch {}

    return settings;
  }

  /**
   * Foydalanuvchi tilini olish (kehlangan, tez).
   */
  async getLanguage(userId: string): Promise<AppLanguage> {
    try {
      const cached = await this.cacheManager.get<UserSettings>(
        `settings:${userId}`,
      );
      if (cached) return cached.language;
    } catch {}

    const settings = await this.getSettings(userId);
    return settings.language;
  }

  // ================================================================
  // ACTIVE SESSIONS / DEVICES
  // ================================================================

  /**
   * Yangi sessiya yaratish (login/refresh paytida).
   */
  async createSession(
    userId: string,
    accessToken: string,
    deviceInfo: {
      deviceName?: string;
      deviceType?: string;
      ipAddress?: string;
    },
    expiresInMs: number,
  ): Promise<UserSession> {
    const tokenHash = this.hashToken(accessToken);

    const session = this.sessionRepository.create({
      userId,
      tokenHash,
      deviceName: deviceInfo.deviceName?.substring(0, 200),
      deviceType: deviceInfo.deviceType?.substring(0, 50),
      ipAddress: deviceInfo.ipAddress?.substring(0, 45),
      lastActiveAt: new Date(),
      expiresAt: new Date(Date.now() + expiresInMs),
    });

    return this.sessionRepository.save(session);
  }

  /**
   * Foydalanuvchining barcha faol sessiyalari.
   */
  async getActiveSessions(userId: string): Promise<UserSession[]> {
    return this.sessionRepository.find({
      where: { userId, isActive: true },
      order: { lastActiveAt: 'DESC' },
      select: [
        'id',
        'deviceName',
        'deviceType',
        'ipAddress',
        'lastActiveAt',
        'createdAt',
      ],
    });
  }

  /**
   * Muayyan sessiyani tugatish (logout device).
   */
  async terminateSession(userId: string, sessionId: string): Promise<void> {
    const session = await this.sessionRepository.findOne({
      where: { id: sessionId, userId, isActive: true },
    });

    if (!session) {
      throw new NotFoundException('Sessiya topilmadi');
    }

    // Sessiyani nofaol qilish
    session.isActive = false;
    await this.sessionRepository.save(session);

    // JWT ni blacklist ga qo'shish
    await this.blacklistToken(session.tokenHash, session.expiresAt);
  }

  /**
   * Barcha sessiyalarni tugatish (logout all devices).
   * Joriy sessiyadan tashqari hammasi.
   */
  async terminateAllSessions(
    userId: string,
    currentTokenHash?: string,
  ): Promise<{ terminated: number }> {
    const sessions = await this.sessionRepository.find({
      where: { userId, isActive: true },
    });

    let terminated = 0;
    for (const session of sessions) {
      if (currentTokenHash && session.tokenHash === currentTokenHash) {
        continue; // Joriy sessiyani o'tkazib yuborish
      }

      session.isActive = false;
      await this.sessionRepository.save(session);
      await this.blacklistToken(session.tokenHash, session.expiresAt);
      terminated++;
    }

    return { terminated };
  }

  /**
   * Sessiya lastActiveAt yangilash (middleware orqali).
   */
  async touchSession(tokenHash: string): Promise<void> {
    await this.sessionRepository
      .createQueryBuilder()
      .update(UserSession)
      .set({ lastActiveAt: new Date() })
      .where('tokenHash = :tokenHash AND isActive = true', { tokenHash })
      .execute()
      .catch(() => {});
  }

  // ================================================================
  // JWT REDIS BLACKLIST
  // ================================================================

  /**
   * JWT tokenni blacklist ga qo'shish.
   * Token hash Redis SET ga TTL bilan qo'shiladi.
   * JwtStrategy har bir so'rovda tekshiradi.
   */
  async blacklistToken(tokenHash: string, expiresAt: Date): Promise<void> {
    try {
      const ttlMs = expiresAt.getTime() - Date.now();
      if (ttlMs <= 0) return; // Token allaqachon muddati tugagan

      const client = this.getRedisClient();
      if (client?.set) {
        await client.set(blacklistKey(tokenHash), '1', { PX: ttlMs });
      } else {
        await this.cacheManager.set(blacklistKey(tokenHash), '1', ttlMs);
      }
    } catch (error: any) {
      this.logger.warn(`JWT blacklist xatosi: ${error.message}`);
    }
  }

  /**
   * JWT token blacklist da bormi tekshirish.
   * JwtStrategy validate() ichida chaqiriladi.
   * O(1) — Redis GET.
   */
  async isTokenBlacklisted(accessToken: string): Promise<boolean> {
    try {
      const tokenHash = this.hashToken(accessToken);
      const client = this.getRedisClient();

      if (client?.get) {
        const result = await client.get(blacklistKey(tokenHash));
        return result !== null;
      }

      const result = await this.cacheManager.get(blacklistKey(tokenHash));
      return result !== null && result !== undefined;
    } catch {
      return false; // Redis xatosi — token ruxsat beriladi (failover)
    }
  }

  // ================================================================
  // CRON — Muddati tugagan sessiyalarni tozalash
  // ================================================================

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanupExpiredSessions(): Promise<void> {
    try {
      const result = await this.sessionRepository.delete({
        expiresAt: LessThan(new Date()),
      });
      if (result.affected && result.affected > 0) {
        this.logger.log(
          `🧹 ${result.affected} ta muddati tugagan sessiya tozalandi`,
        );
      }
    } catch (error: any) {
      this.logger.error(`Sessiya tozalash xatosi: ${error.message}`);
    }
  }

  // ================================================================
  // YORDAMCHI
  // ================================================================

  /**
   * Token hash (SHA-256) — blacklist va session lookup uchun.
   */
  hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private getRedisClient(): any {
    try {
      const store = (this.cacheManager as any).store;
      if (store?.client) return store.client;
    } catch {}
    return null;
  }
}
