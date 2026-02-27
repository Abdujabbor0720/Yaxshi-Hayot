/**
 * ============================================================================
 * CHAT MODULE — Dual-Chat tizimi (Standard + Secret E2EE)
 * ============================================================================
 *
 * Tarkibi:
 * - ChatGateway — WebSocket event handler'lari (16 ta event)
 * - WsAuthService — JWT handshake autentifikatsiya
 * - WsRateLimiter — Sliding window rate limiting (DDoS himoya)
 * - ConnectionManager — O(1) ulanishlar boshqaruvi
 * - SecretChatSignaling — E2EE DH kalit almashinuvi va relay
 * - Message entity — Standard chat xabarlari (DB saqlash)
 * - ChatRoom entity — Suhbat xonalari (direct/group/secret)
 *
 * Dual-Chat:
 * - Standard: xabarlar PostgreSQL'da saqlanadi + GIN qidiruv
 * - Secret: serverda SAQLANMAYDI, faqat relay (E2EE)
 */

import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { ChatGateway } from './chat.gateway.js';
import { WsAuthService } from './guards/ws-auth.service.js';
import { WsRateLimiter } from './guards/ws-rate-limiter.js';
import { ConnectionManager } from './services/connection-manager.service.js';
import { ThrottleBuffer } from './services/throttle-buffer.service.js';
import { SecretChatSignaling } from './services/secret-chat-signaling.service.js';
import { Message } from './entities/message.entity.js';
import { ChatRoom } from './entities/chat-room.entity.js';
import { EncryptedMessage } from './entities/encrypted-message.entity.js';
import { User } from '../users/entities/user.entity.js';
import { ModerationModule } from '../moderation/moderation.module.js';
import { StatsModule } from '../stats/stats.module.js';

@Module({
  imports: [
    // Message, ChatRoom va User entitylari uchun repository
    TypeOrmModule.forFeature([Message, ChatRoom, EncryptedMessage, User]),

    // JWT tekshirish uchun — access token secret bilan
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.get<string>('jwt.accessSecret'),
      }),
    }),

    // Moderatsiya moduli — forwardRef (circular dependency)
    forwardRef(() => ModerationModule),

    // Stats moduli — forwardRef (Stats → Chat → Stats circular)
    forwardRef(() => StatsModule),
  ],
  providers: [
    ChatGateway,
    WsAuthService,
    WsRateLimiter,
    ConnectionManager,
    ThrottleBuffer,
    SecretChatSignaling,
  ],
  exports: [ConnectionManager],
})
export class ChatModule {}
