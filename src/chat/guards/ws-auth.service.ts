/**
 * ============================================================================
 * JWT WebSocket HANDSHAKE GUARD — Autentifikatsiya
 * ============================================================================
 *
 * Nima uchun kerak:
 * - HTTP JWT Guard WebSocket'da ishlamaydi (Passport HTTP-ga bog'langan)
 * - WS handshake paytida JWT tekshiriladi (har bir xabarda emas!)
 * - Token URL query yoki header orqali yuboriladi:
 *   ws://localhost:3000?token=eyJhbG... (query — mobil ilovalar uchun)
 *   Authorization: Bearer eyJhbG...     (header — web ilovalar uchun)
 *
 * Xavfsizlik:
 * - Token faqat handshake paytida tekshiriladi (1 marta per ulanish)
 * - Token muddati o'tgan bo'lsa, ulanish rad etiladi
 * - Foydalanuvchi nofaol bo'lsa, ulanish rad etiladi
 * - Rate limiting alohida (ws-rate-limiter.ts)
 *
 * Ishlash:
 * - Handshake = HTTP Upgrade so'rovi (faqat 1 marta)
 * - Token tekshiruvi: ~0.5ms (JWT verify) + ~2ms (DB query)
 * - Keyingi xabarlar uchun tekshiruv YO'Q (client allaqachon autentifikatsiyadan o'tgan)
 */

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { JwtPayload } from '../../auth/interfaces/jwt-payload.interface.js';
import { AuthenticatedWebSocket } from '../services/connection-manager.service.js';
import { IncomingMessage } from 'http';

/** Handshake natijasi */
export interface HandshakeResult {
  /** Autentifikatsiya muvaffaqiyatlimi */
  authenticated: boolean;
  /** Foydalanuvchi (muvaffaqiyatli bo'lsa) */
  user?: User;
  /** Xatolik sababi (muvaffaqiyatsiz bo'lsa) */
  reason?: string;
}

@Injectable()
export class WsAuthService {
  private readonly logger = new Logger(WsAuthService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  /**
   * WebSocket handshake paytida JWT autentifikatsiya.
   *
   * Token olish usullari (prioritet tartibida):
   * 1. URL query: ws://host?token=xxx
   * 2. Authorization header: Bearer xxx
   * 3. Sec-WebSocket-Protocol header: xxx (ba'zi client'lar uchun)
   *
   * @param request - HTTP Upgrade so'rovi
   * @returns HandshakeResult — foydalanuvchi yoki xatolik
   */
  async authenticate(request: IncomingMessage): Promise<HandshakeResult> {
    try {
      // 1. Tokenni olish
      const token = this.extractToken(request);

      if (!token) {
        return { authenticated: false, reason: 'Token topilmadi' };
      }

      // 2. JWT tekshirish
      const payload = await this.verifyToken(token);

      if (!payload) {
        return { authenticated: false, reason: 'Token noto\'g\'ri yoki muddati o\'tgan' };
      }

      // 3. Foydalanuvchini DB'dan olish
      const user = await this.userRepository.findOne({
        where: { id: payload.sub, isActive: true },
        select: ['id', 'firstName', 'lastName', 'username', 'role', 'isActive'],
      });

      if (!user) {
        return { authenticated: false, reason: 'Foydalanuvchi topilmadi yoki nofaol' };
      }

      return { authenticated: true, user };
    } catch (error) {
      this.logger.warn(`⚠️ WS auth xatosi: ${(error as Error).message}`);
      return { authenticated: false, reason: 'Autentifikatsiya xatosi' };
    }
  }

  /**
   * Autentifikatsiya qilingan WebSocket'ga user ma'lumotlarini biriktirish.
   */
  attachUserToSocket(
    client: AuthenticatedWebSocket,
    user: User,
  ): void {
    client.userId = user.id;
    client.userRole = user.role;
    client.connectedAt = Date.now();
    client.isAlive = true;
  }

  // ================================================================
  // PRIVATE — Token extraction va verification
  // ================================================================

  /**
   * Tokenni HTTP so'rovdan olish.
   * Uch joydan qidiradi (prioritet tartibida).
   */
  private extractToken(request: IncomingMessage): string | null {
    // 1. URL query parameter: ?token=xxx
    const url = request.url || '';
    const urlParams = new URL(url, 'http://localhost');
    const queryToken = urlParams.searchParams.get('token');
    if (queryToken) return queryToken;

    // 2. Authorization header: Bearer xxx
    const authHeader = request.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      return authHeader.slice(7);
    }

    // 3. Sec-WebSocket-Protocol header (fallback)
    const protocols = request.headers['sec-websocket-protocol'];
    if (typeof protocols === 'string' && protocols.length > 20) {
      // Protocol sifatida token kelgan bo'lishi mumkin
      return protocols;
    }

    return null;
  }

  /**
   * JWT tokenni tekshirish.
   */
  private async verifyToken(token: string): Promise<JwtPayload | null> {
    try {
      const secret = this.configService.get<string>('jwt.accessSecret');
      const payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret,
      });

      // Faqat access token qabul qilinadi
      if (payload.type !== 'access') {
        return null;
      }

      return payload;
    } catch {
      return null;
    }
  }
}
