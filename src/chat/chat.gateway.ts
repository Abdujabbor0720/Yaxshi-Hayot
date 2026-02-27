/**
 * ============================================================================
 * CHAT GATEWAY — Dual-Chat WebSocket (Standard + Secret E2EE) — 300K CCU
 * ============================================================================
 *
 * 300K CCU Optimizatsiyalar:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  ✅ MessagePack — safeSend o'rniga ConnectionManager.sendToUser │
 * │  ✅ ThrottleBuffer — typing eventlari 500ms oynada batch       │
 * │  ✅ sendToRoom — 1 marta serialize, P marta send               │
 * │  ✅ Backpressure — ConnectionManager'dagi priority tizimi       │
 * │  ✅ check_online batch — ThrottleBuffer orqali deduplicate     │
 * │  ✅ Log sampling — har 100-chi ulanish loglanadi               │
 * │  ✅ 50K room cache — 10K → 50K (300K CCU uchun yetarli)       │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │                     DUAL CHAT GATEWAY                          │
 * │                                                                │
 * │  ┌──────────────────────────────────────────────────────────┐  │
 * │  │              STANDARD CHAT (DB saqlash)                  │  │
 * │  │  send_message → DB INSERT → real-time delivery           │  │
 * │  │  edit_message → ownership check → DB UPDATE              │  │
 * │  │  delete_message → ownership check → soft delete          │  │
 * │  │  get_messages → keyset pagination (createdAt cursor)     │  │
 * │  └──────────────────────────────────────────────────────────┘  │
 * │                                                                │
 * │  ┌──────────────────────────────────────────────────────────┐  │
 * │  │              SECRET CHAT (E2EE — DB'da YO'Q)             │  │
 * │  │  dh_init → Diffie-Hellman kalit almashinuvi boshlash     │  │
 * │  │  dh_accept → kalit almashinuvini yakunlash               │  │
 * │  │  secret_message → encrypted blob relay (SAQLANMAYDI)     │  │
 * │  │  terminate_secret → sessiyani yakunlash                  │  │
 * │  └──────────────────────────────────────────────────────────┘  │
 * │                                                                │
 * │  ┌──────────────────────────────────────────────────────────┐  │
 * │  │              UMUMIY EVENTLAR                              │  │
 * │  │  create_room → yangi suhbat xonasi yaratish              │  │
 * │  │  get_rooms → foydalanuvchi suhbatlari ro'yxati            │  │
 * │  │  mark_read → xabarlarni o'qildi belgilash                │  │
 * │  │  typing → ThrottleBuffer orqali batch yuborish           │  │
 * │  │  check_online → ThrottleBuffer orqali batch javob        │  │
 * │  │  search_messages → GIN full-text qidiruv                 │  │
 * │  └──────────────────────────────────────────────────────────┘  │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Keyset Pagination (OFFSET/LIMIT emas):
 * - OFFSET 100000 = 100K qator skip = O(n) SEKIN
 * - WHERE createdAt < :cursor = index seek = O(log n) TEZKOR
 * - 10M xabarda ham bir xil tezlik
 *
 * Xabar tahrirlash/o'chirish — faqat egasi:
 * - senderId === client.userId tekshiruvi
 * - Boshqa foydalanuvchi o'zgartira olmaydi
 */

import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets';
import { Logger, OnModuleDestroy, Inject, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Server } from 'ws';
import { IncomingMessage } from 'http';
import { LRUCache } from 'lru-cache';
import { Message } from './entities/message.entity.js';
import { ChatRoom, ChatRoomType } from './entities/chat-room.entity.js';
import { WsAuthService } from './guards/ws-auth.service.js';
import { WsRateLimiter } from './guards/ws-rate-limiter.js';
import { ConnectionManager } from './services/connection-manager.service.js';
import type { AuthenticatedWebSocket } from './services/connection-manager.service.js';
import { ThrottleBuffer } from './services/throttle-buffer.service.js';
import { SecretChatSignaling } from './services/secret-chat-signaling.service.js';
import type { DHInitPayload, DHAcceptPayload, EncryptedPacket } from './services/secret-chat-signaling.service.js';
import { ModerationService } from '../moderation/moderation.service.js';
import { MetricsService } from '../common/metrics/metrics.service.js';
import { StatsService } from '../stats/stats.service.js';

// ================================================================
// PAYLOAD INTERFEYSLARI — Client'dan keladigan ma'lumotlar
// ================================================================

/** Xabar yuborish */
interface SendMessagePayload {
  roomId: string;
  text: string;
  replyToId?: string;
}

/** Xabarni tahrirlash */
interface EditMessagePayload {
  messageId: string;
  text: string;
}

/** Xabarni o'chirish */
interface DeleteMessagePayload {
  messageId: string;
}

/** Xabarlarni olish — Keyset Pagination */
interface GetMessagesPayload {
  roomId: string;
  /** Keyset cursor — oxirgi xabarning createdAt qiymati (ISO string) */
  cursor?: string;
  limit?: number;
}

/** Xabar qidirish */
interface SearchMessagesPayload {
  roomId: string;
  query: string;
  cursor?: string;
  limit?: number;
}

/** Xona yaratish */
interface CreateRoomPayload {
  type: 'direct' | 'group' | 'secret';
  participantIds: string[];
  name?: string;
  selfDestructSeconds?: number;
}

/**
 * Log sampling — 300K CCU da har bir ulanishni loglash mumkin emas.
 * Har LOG_SAMPLE_RATE-chi ulanish loglanadi.
 * 300K CCU → 3000 log/session (100x kam).
 */
const LOG_SAMPLE_RATE = 100;

@WebSocketGateway({
  cors: { origin: '*' },
})
export class ChatGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  private readonly logger = new Logger(ChatGateway.name);

  @WebSocketServer()
  server: Server;

  /** Ulanish hisoblagichi — log sampling uchun */
  private connectionCounter = 0;

  /**
   * Room participant LRU cache — DB querylarini 90%+ kamaytirish.
   *
   * handleTyping/handleMarkRead/handleEdit/handleDelete har bir eventda
   * room.findOne() chaqirar edi → 300K CCU da soniyada minglab keraksiz SELECT.
   *
   * LRU cache: max 50K room, 60s TTL, ~10MB RAM.
   * 300K CCU uchun 50K xona yetarli (o'rtacha 6 user/room).
   * Cache invalidation: create_room, room update.
   */
  private readonly roomParticipantCache = new LRUCache<string, { participants: string[]; type: ChatRoomType }>({
    max: 50_000,
    ttl: 60_000, // 60s — participant list kamdan-kam o'zgaradi
  });

  constructor(
    private readonly authService: WsAuthService,
    private readonly rateLimiter: WsRateLimiter,
    private readonly connectionManager: ConnectionManager,
    private readonly throttleBuffer: ThrottleBuffer,
    private readonly secretSignaling: SecretChatSignaling,
    private readonly moderationService: ModerationService,
    private readonly metrics: MetricsService,
    @Inject(forwardRef(() => StatsService))
    private readonly statsService: StatsService,
    @InjectRepository(Message)
    private readonly messageRepository: Repository<Message>,
    @InjectRepository(ChatRoom)
    private readonly roomRepository: Repository<ChatRoom>,
  ) {}

  // ================================================================
  // LIFECYCLE — Ulanish hayot davri
  // ================================================================

  afterInit(): void {
    this.logger.log('🔌 Dual-Chat Gateway ishga tushdi (300K CCU optimized)');
    this.logger.log(
      '📊 Rejimlar: Standard Chat (DB) + Secret Chat (E2EE)',
    );

    // ThrottleBuffer callback'larni sozlash
    this.setupThrottleCallbacks();
  }

  /**
   * ThrottleBuffer flush callback'larini sozlash.
   * Typing va online_check eventlari ThrottleBuffer orqali batch yuboriladi.
   */
  private setupThrottleCallbacks(): void {
    // Typing batch — 500ms oynada to'plangan typing eventlar
    this.throttleBuffer.setTypingFlushCallback((recipientId, events) => {
      if (events.length === 1) {
        // Bitta event — oddiy yuborish (batch overhead yo'q)
        this.connectionManager.sendToUser(recipientId, 'user_typing', {
          roomId: events[0].roomId,
          userId: events[0].userId,
          isTyping: events[0].isTyping,
        });
      } else {
        // Bir nechta event — batch sifatida yuborish
        this.connectionManager.sendToUser(recipientId, 'typing_batch', {
          events: events.map(e => ({
            roomId: e.roomId,
            userId: e.userId,
            isTyping: e.isTyping,
          })),
        });
      }
    });

    // Online check batch — 500ms oynada to'plangan so'rovlar
    this.throttleBuffer.setOnlineFlushCallback((requesterId, userIds) => {
      const onlineStatus: Record<string, boolean> = {};
      for (const id of userIds) {
        onlineStatus[id] = this.connectionManager.isOnline(id);
      }
      this.connectionManager.sendToUser(requesterId, 'online_status', onlineStatus);
    });
  }

  /**
   * Graceful shutdown — barcha resurslarni tozalash.
   */
  onModuleDestroy(): void {
    this.roomParticipantCache.clear();
    this.logger.log('🧹 ChatGateway resurslar tozalandi');
  }

  /**
   * Room participants'ni LRU cache orqali olish.
   * Cache miss → DB query → cache set.
   * Typing/mark_read/edit/delete uchun DB load'ni 90%+ kamaytiradi.
   */
  private async getRoomParticipants(
    roomId: string,
  ): Promise<{ participants: string[]; type: ChatRoomType } | null> {
    const cached = this.roomParticipantCache.get(roomId);
    if (cached) return cached;

    const room = await this.roomRepository
      .createQueryBuilder('room')
      .select(['room.id', 'room.participants', 'room.type'])
      .where('room.id = :id', { id: roomId })
      .getOne();

    if (!room) return null;

    const entry = { participants: room.participants, type: room.type };
    this.roomParticipantCache.set(roomId, entry);
    return entry;
  }

  /**
   * Yangi client ulanganida — JWT Handshake.
   *
   * 300K CCU optimizatsiya:
   * - Log sampling: har 100-chi ulanish loglanadi (300K → 3K log)
   * - Prometheus: har ulanishda yangilanadi (gauge, kam overhead)
   */
  async handleConnection(
    client: AuthenticatedWebSocket,
    ...args: any[]
  ): Promise<void> {
    const request: IncomingMessage | undefined = args[0];

    if (!request) {
      client.close(4400, 'Bad Request');
      return;
    }

    const result = await this.authService.authenticate(request);

    if (!result.authenticated || !result.user) {
      client.close(4401, result.reason || 'Unauthorized');
      return;
    }

    this.authService.attachUserToSocket(client, result.user);
    this.connectionManager.add(result.user.id, client);

    // Prometheus metrikalari yangilash
    this.metrics.wsActiveConnections.set(this.connectionManager.getTotalConnections());
    this.metrics.wsUniqueUsers.set(this.connectionManager.getUniqueUsers());

    // Connected xabarini MessagePack orqali yuborish
    this.connectionManager.sendToUser(result.user.id, 'connected', {
      userId: result.user.id,
      username: result.user.username,
      message: 'WebSocket ulanish muvaffaqiyatli',
      features: ['standard_chat', 'secret_chat', 'edit', 'delete', 'search'],
    });

    // Secret chat: offline vaqtida kelgan encrypted blob'larni yetkazish
    this.secretSignaling.deliverPendingMessages(result.user.id).catch(() => {});

    // Log sampling — har 100-chi ulanish loglanadi
    this.connectionCounter++;
    if (this.connectionCounter % LOG_SAMPLE_RATE === 0) {
      this.logger.log(
        `✅ Jami: ${this.connectionManager.getTotalConnections()} | ` +
          `Users: ${this.connectionManager.getUniqueUsers()} | ` +
          `Sampled #${this.connectionCounter}`,
      );
    }
  }

  /**
   * Client uzilib ketganda — barcha resurslar tozalanadi.
   *
   * 300K CCU: ThrottleBuffer cleanup — memory leak oldini olish.
   */
  handleDisconnect(client: AuthenticatedWebSocket): void {
    if (client.userId) {
      this.connectionManager.remove(client.userId, client);
      this.rateLimiter.reset(client.userId);
      // Secret chat sessiyalarini tozalash
      this.secretSignaling.cleanupUserSessions(client.userId);
      // ThrottleBuffer — disconnect bo'lgan user uchun timer/buffer tozalash
      this.throttleBuffer.cleanupUser(client.userId);

      // Prometheus metrikalari yangilash
      this.metrics.wsActiveConnections.set(this.connectionManager.getTotalConnections());
      this.metrics.wsUniqueUsers.set(this.connectionManager.getUniqueUsers());

      // Log sampling
      if (this.connectionCounter % LOG_SAMPLE_RATE === 0) {
        this.logger.log(
          `❌ Jami: ${this.connectionManager.getTotalConnections()} | uzildi`,
        );
      }
    }
  }

  // ================================================================
  // XONA BOSHQARUVI — "create_room", "get_rooms"
  // ================================================================

  /**
   * Yangi suhbat xonasi yaratish — direct, group yoki secret.
   */
  @SubscribeMessage('create_room')
  async handleCreateRoom(
    client: AuthenticatedWebSocket,
    payload: CreateRoomPayload,
  ): Promise<void> {
    if (!client.userId) {
      return;
    }

    if (!payload?.participantIds?.length || !payload?.type) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'type va participantIds majburiy' });
      return;
    }

    const validTypes: string[] = ['direct', 'group', 'secret'];
    if (!validTypes.includes(payload.type)) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'type: direct, group yoki secret' });
      return;
    }

    // Direct va secret chat faqat 1 ta participant (o'zi + 1)
    if ((payload.type === 'direct' || payload.type === 'secret') && payload.participantIds.length !== 1) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'Direct/secret chat faqat 1 ta suhbatdosh' });
      return;
    }

    // O'zini participants ro'yxatiga qo'shish
    const allParticipants = [client.userId, ...payload.participantIds.filter(id => id !== client.userId)];

    // Direct chat uchun mavjud xonani tekshirish
    if (payload.type === 'direct') {
      const existing = await this.roomRepository
        .createQueryBuilder('room')
        .where('room.type = :type', { type: ChatRoomType.DIRECT })
        .andWhere('room.participants @> :participants', {
          participants: allParticipants,
        })
        .andWhere('array_length(room.participants, 1) = 2')
        .getOne();

      if (existing) {
        this.connectionManager.sendToUser(client.userId, 'room_created', { room: existing, existing: true });
        return;
      }
    }

    const room = this.roomRepository.create({
      type: payload.type as ChatRoomType,
      participants: allParticipants,
      createdBy: client.userId,
      name: payload.name || null,
      selfDestructSeconds: payload.type === 'secret' ? (payload.selfDestructSeconds || 0) : 0,
    });

    const savedRoom = await this.roomRepository.save(room).catch(err => {
      this.logger.error(`Xona yaratish xatosi: ${err.message}`);
      return null;
    });

    if (!savedRoom) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'Xona yaratilmadi' });
      return;
    }

    // Redis counter yangilash — yangi chat xonasi yaratildi
    this.statsService.incrChatRooms().catch(() => {});

    // Cache yangilash — yangi xona darhol cache'da bo'lishi kerak
    this.roomParticipantCache.set(savedRoom.id, {
      participants: savedRoom.participants,
      type: savedRoom.type,
    });

    // Barcha ishtirokchilarga xabar berish
    for (const participantId of allParticipants) {
      this.connectionManager.sendToUser(participantId, 'room_created', {
        room: savedRoom,
        existing: false,
      });
    }
  }

  /**
   * Foydalanuvchining suhbat xonalari ro'yxati.
   */
  @SubscribeMessage('get_rooms')
  async handleGetRooms(
    client: AuthenticatedWebSocket,
    payload: { cursor?: string; limit?: number },
  ): Promise<void> {
    if (!client.userId) {
      return;
    }

    const limit = Math.min(payload?.limit || 30, 50);

    const qb = this.roomRepository
      .createQueryBuilder('room')
      .where('room.participants @> :userId', { userId: [client.userId] })
      .orderBy('room.updatedAt', 'DESC')
      .take(limit + 1);

    if (payload?.cursor) {
      qb.andWhere('room.updatedAt < :cursor', { cursor: new Date(payload.cursor) });
    }

    const rooms = await qb.getMany();
    const hasMore = rooms.length > limit;
    const data = hasMore ? rooms.slice(0, limit) : rooms;

    this.connectionManager.sendToUser(client.userId, 'rooms', {
      data,
      hasMore,
      nextCursor: hasMore ? data[data.length - 1]?.updatedAt?.toISOString() : null,
    });
  }

  // ================================================================
  // STANDARD CHAT — Xabar yuborish (DB saqlash)
  // ================================================================

  /**
   * Xabar yuborish — standard chat (DB'ga saqlanadi).
   *
   * Keyset pagination bilan ishlaydi:
   * createdAt TIMESTAMPTZ(3) — millisekund aniqlik.
   */
  @SubscribeMessage('send_message')
  async handleSendMessage(
    client: AuthenticatedWebSocket,
    payload: SendMessagePayload,
  ): Promise<void> {
    if (!client.userId) {
      return;
    }

    // Rate limit
    const rateResult = this.rateLimiter.check(client.userId);
    if (!rateResult.allowed) {
      this.connectionManager.sendToUser(client.userId, 'error', {
        message: 'Juda ko\'p xabar. Biroz kuting.',
        retryAfterMs: rateResult.retryAfterMs,
      });
      return;
    }

    // Validatsiya
    if (!payload?.roomId || !payload?.text) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'roomId va text majburiy' });
      return;
    }

    const text = payload.text.trim();
    if (text.length === 0 || text.length > 4000) {
      this.connectionManager.sendToUser(client.userId, 'error', {
        message: 'Xabar uzunligi 1-4000 belgi orasida bo\'lishi kerak',
      });
      return;
    }

    // Xona mavjudligi va ruxsat tekshiruvi
    const room = await this.getRoomParticipants(payload.roomId);

    if (!room) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'Suhbat xonasi topilmadi' });
      return;
    }

    if (!room.participants.includes(client.userId)) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'Siz bu suhbat ishtirokchisi emassiz' });
      return;
    }

    // Secret chat xabarlari DB'ga SAQLANMAYDI
    if (room.type === ChatRoomType.SECRET) {
      this.connectionManager.sendToUser(client.userId, 'error', {
        message: 'Secret chat uchun "secret_message" eventini ishlating',
      });
      return;
    }

    // DB'ga saqlash
    const message = this.messageRepository.create({
      roomId: payload.roomId,
      senderId: client.userId,
      text,
      replyToId: payload.replyToId || null,
    });

    const savedMessage = await this.messageRepository.save(message).catch(err => {
      this.logger.error(`💾 Xabar saqlash xatosi: ${err.message}`);
      return null;
    });

    if (!savedMessage) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'Xabar saqlanmadi' });
      return;
    }

    // Redis INCR — bugungi xabarlar hisoblagichi
    this.statsService.incrTodayMessages().catch(() => {});

    // Xona metadata yangilash (lastMessagePreview, lastMessageAt)
    await this.roomRepository.update(payload.roomId, {
      lastMessagePreview: text.length > 200 ? text.slice(0, 197) + '...' : text,
      lastMessageAt: savedMessage.createdAt,
    }).catch(() => { /* skip */ });

    // Xabar ma'lumotlari
    const messageData = {
      id: savedMessage.id,
      roomId: savedMessage.roomId,
      senderId: client.userId,
      text,
      isEdited: false,
      replyToId: savedMessage.replyToId,
      createdAt: savedMessage.createdAt.toISOString(),
    };

    // Barcha xona ishtirokchilariga yuborish — sendToRoom (serialize-once)
    this.connectionManager.sendToRoom(
      room.participants,
      'new_message',
      messageData,
    );

    // Prometheus — xabar counter
    this.metrics.wsMessagesTotal.inc({ event: 'send_message' });

    // 🤖 AI Moderatsiya — asinxron (asosiy oqimni bloklaMAYDI)
    // Secret chat xabarlari bu yerga KELMAYDI (yuqorida tekshirilgan)
    this.moderationService.enqueueModeration({
      messageId: savedMessage.id,
      roomId: savedMessage.roomId,
      senderId: client.userId,
      text,
    }).catch(() => { /* moderatsiya xatosi xabar yuborishni to'xtatmasin */ });

    // Rate limit ogohlantirishi
    if (rateResult.remaining <= 5) {
      this.connectionManager.sendToUser(client.userId, 'rate_limit_warning', {
        remaining: rateResult.remaining,
      });
    }
  }

  // ================================================================
  // XABARNI TAHRIRLASH — Faqat egasi (Telegram kabi)
  // ================================================================

  /**
   * Xabarni tahrirlash — faqat yuboruvchi o'zgartira oladi.
   *
   * Xavfsizlik: senderId === client.userId tekshiruvi.
   * isEdited = true bo'ladi, updatedAt yangilanadi.
   * Eski matn SAQLANMAYDI (Telegram kabi).
   */
  @SubscribeMessage('edit_message')
  async handleEditMessage(
    client: AuthenticatedWebSocket,
    payload: EditMessagePayload,
  ): Promise<void> {
    if (!client.userId) {
      return;
    }

    if (!payload?.messageId || !payload?.text) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'messageId va text majburiy' });
      return;
    }

    const newText = payload.text.trim();
    if (newText.length === 0 || newText.length > 4000) {
      this.connectionManager.sendToUser(client.userId, 'error', {
        message: 'Xabar uzunligi 1-4000 belgi orasida bo\'lishi kerak',
      });
      return;
    }

    // Xabarni olish
    const message = await this.messageRepository.findOne({
      where: { id: payload.messageId, isDeleted: false },
    });

    if (!message) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'Xabar topilmadi' });
      return;
    }

    // ⚠️ OWNERSHIP CHECK — faqat egasi tahrirlashi mumkin
    if (message.senderId !== client.userId) {
      this.connectionManager.sendToUser(client.userId, 'error', {
        message: 'Faqat o\'z xabaringizni tahrirlashingiz mumkin',
      });
      return;
    }

    // DB yangilash — isEdited=true, updatedAt avtomatik
    await this.messageRepository.update(payload.messageId, {
      text: newText,
      isEdited: true,
    });

    // Xona olish (cached) — ishtirokchilarga xabar berish uchun
    const room = await this.getRoomParticipants(message.roomId);

    if (!room) return;

    // Barcha ishtirokchilarga "xabar tahrirlandi" — sendToRoom (serialize-once)
    this.connectionManager.sendToRoom(room.participants, 'message_edited', {
      messageId: payload.messageId,
      roomId: message.roomId,
      text: newText,
      isEdited: true,
      editedBy: client.userId,
      updatedAt: new Date().toISOString(),
    });
  }

  // ================================================================
  // XABARNI O'CHIRISH — Faqat egasi (Soft Delete)
  // ================================================================

  /**
   * Xabarni o'chirish — faqat yuboruvchi o'chira oladi.
   *
   * Soft delete: isDeleted=true, matn tozalanadi.
   * Keyset pagination buzilmaydi (qator fizik o'chirilmaydi).
   */
  @SubscribeMessage('delete_message')
  async handleDeleteMessage(
    client: AuthenticatedWebSocket,
    payload: DeleteMessagePayload,
  ): Promise<void> {
    if (!client.userId) {
      return;
    }

    if (!payload?.messageId) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'messageId majburiy' });
      return;
    }

    const message = await this.messageRepository.findOne({
      where: { id: payload.messageId, isDeleted: false },
    });

    if (!message) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'Xabar topilmadi' });
      return;
    }

    // ⚠️ OWNERSHIP CHECK — faqat egasi o'chira oladi
    if (message.senderId !== client.userId) {
      this.connectionManager.sendToUser(client.userId, 'error', {
        message: 'Faqat o\'z xabaringizni o\'chirishingiz mumkin',
      });
      return;
    }

    // Soft delete
    await this.messageRepository.update(payload.messageId, {
      isDeleted: true,
      text: '', // Matnni tozalash (maxfiylik)
    });

    // Xona olish (cached)
    const room = await this.getRoomParticipants(message.roomId);

    if (!room) return;

    // Barcha ishtirokchilarga xabar — sendToRoom (serialize-once)
    this.connectionManager.sendToRoom(room.participants, 'message_deleted', {
      messageId: payload.messageId,
      roomId: message.roomId,
      deletedBy: client.userId,
    });
  }

  // ================================================================
  // XABARLARNI OLISH — Keyset Pagination
  // ================================================================

  /**
   * Suhbat xabarlarini olish — Keyset Pagination.
   *
   * OFFSET/LIMIT emas, balki:
   *   WHERE roomId = :rid AND createdAt < :cursor
   *   ORDER BY createdAt DESC
   *   LIMIT :limit
   *
   * Nega Keyset:
   * - OFFSET 100000 = PostgreSQL 100K qator skip qiladi = O(n)
   * - WHERE createdAt < :cursor = B-tree index seek = O(log n)
   * - 10M xabarda ham <5ms javob vaqti
   *
   * Cursor: createdAt ISO string (ms aniqlik).
   */
  @SubscribeMessage('get_messages')
  async handleGetMessages(
    client: AuthenticatedWebSocket,
    payload: GetMessagesPayload,
  ): Promise<void> {
    if (!client.userId) {
      return;
    }

    const rateResult = this.rateLimiter.check(client.userId);
    if (!rateResult.allowed) {
      this.connectionManager.sendToUser(client.userId, 'error', {
        message: 'Juda ko\'p so\'rov. Biroz kuting.',
        retryAfterMs: rateResult.retryAfterMs,
      });
      return;
    }

    if (!payload?.roomId) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'roomId majburiy' });
      return;
    }

    // Xonaga kirish huquqi (cached)
    const room = await this.getRoomParticipants(payload.roomId);

    if (!room || !room.participants.includes(client.userId)) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'Suhbat topilmadi yoki ruxsat yo\'q' });
      return;
    }

    // Secret chat xabarlari DB'da YO'Q
    if (room.type === ChatRoomType.SECRET) {
      this.connectionManager.sendToUser(client.userId, 'messages', {
        data: [],
        hasMore: false,
        nextCursor: null,
        info: 'Secret chat xabarlari serverda saqlanmaydi',
      });
      return;
    }

    const limit = Math.min(payload.limit || 50, 100);

    // Keyset Pagination query — O(log n) tezlikda
    const qb = this.messageRepository
      .createQueryBuilder('msg')
      .where('msg.roomId = :roomId', { roomId: payload.roomId })
      .andWhere('msg.isDeleted = false')
      .orderBy('msg.createdAt', 'DESC')
      .take(limit + 1);

    // Cursor — createdAt bo'yicha keyset
    if (payload.cursor) {
      qb.andWhere('msg.createdAt < :cursor', {
        cursor: new Date(payload.cursor),
      });
    }

    const messages = await qb.getMany();
    const hasMore = messages.length > limit;
    const data = hasMore ? messages.slice(0, limit) : messages;

    this.connectionManager.sendToUser(client.userId, 'messages', {
      data: data.reverse(), // Eski → yangi tartib
      hasMore,
      nextCursor: hasMore
        ? data[data.length - 1]?.createdAt?.toISOString()
        : null,
    });
  }

  // ================================================================
  // XABAR QIDIRUV — GIN Full-Text Search
  // ================================================================

  /**
   * Suhbat ichida xabar qidirish — PostgreSQL GIN indeks bilan.
   *
   * GIN indeks: CREATE INDEX idx_msg_text_search ON messages
   *   USING gin(to_tsvector('simple', text))
   * Query: WHERE to_tsvector('simple', text) @@ plainto_tsquery(:query)
   */
  @SubscribeMessage('search_messages')
  async handleSearchMessages(
    client: AuthenticatedWebSocket,
    payload: SearchMessagesPayload,
  ): Promise<void> {
    if (!client.userId) {
      return;
    }

    if (!payload?.roomId || !payload?.query) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'roomId va query majburiy' });
      return;
    }

    // Qidiruv so'zini tozalash (SQL injection himoyasi)
    const searchQuery = payload.query.trim().replace(/[^\w\s\u0400-\u04FF]/g, '');
    if (searchQuery.length < 2 || searchQuery.length > 100) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'Qidiruv so\'zi 2-100 belgi' });
      return;
    }

    // Xonaga kirish huquqi (cached)
    const room = await this.getRoomParticipants(payload.roomId);

    if (!room || !room.participants.includes(client.userId)) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: 'Ruxsat yo\'q' });
      return;
    }

    if (room.type === ChatRoomType.SECRET) {
      this.connectionManager.sendToUser(client.userId, 'search_results', {
        data: [],
        info: 'Secret chat xabarlarini qidirib bo\'lmaydi',
      });
      return;
    }

    const limit = Math.min(payload.limit || 20, 50);

    const qb = this.messageRepository
      .createQueryBuilder('msg')
      .where('msg.roomId = :roomId', { roomId: payload.roomId })
      .andWhere('msg.isDeleted = false')
      .andWhere(
        "to_tsvector('simple', msg.text) @@ plainto_tsquery('simple', :query)",
        { query: searchQuery },
      )
      .orderBy('msg.createdAt', 'DESC')
      .take(limit + 1);

    if (payload.cursor) {
      qb.andWhere('msg.createdAt < :cursor', {
        cursor: new Date(payload.cursor),
      });
    }

    const messages = await qb.getMany();
    const hasMore = messages.length > limit;
    const data = hasMore ? messages.slice(0, limit) : messages;

    this.connectionManager.sendToUser(client.userId, 'search_results', {
      data,
      hasMore,
      nextCursor: hasMore
        ? data[data.length - 1]?.createdAt?.toISOString()
        : null,
      query: searchQuery,
    });
  }

  // ================================================================
  // SECRET CHAT — E2EE Diffie-Hellman
  // ================================================================

  /**
   * DH handshake boshlash — Alice public key yuboradi.
   */
  @SubscribeMessage('dh_init')
  handleDHInit(
    client: AuthenticatedWebSocket,
    payload: DHInitPayload,
  ): void {
    if (!client.userId) {
      return;
    }

    const result = this.secretSignaling.initiateHandshake(client.userId, payload);

    if (!result.success) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: result.error });
    } else {
      this.connectionManager.sendToUser(client.userId, 'dh_initiated', {
        roomId: payload.roomId,
        message: 'Kalit almashinuvi boshlandi. Javob kutilmoqda...',
      });
    }
  }

  /**
   * DH handshake qabul qilish — Bob public key yuboradi.
   */
  @SubscribeMessage('dh_accept')
  handleDHAccept(
    client: AuthenticatedWebSocket,
    payload: DHAcceptPayload,
  ): void {
    if (!client.userId) {
      return;
    }

    const result = this.secretSignaling.acceptHandshake(client.userId, payload);

    if (!result.success) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: result.error });
    } else {
      this.connectionManager.sendToUser(client.userId, 'dh_established', {
        roomId: payload.roomId,
        message: 'Kalit almashinuvi yakunlandi. Xavfsiz suhbat tayyor!',
      });
    }
  }

  /**
   * Shifrlangan xabar yuborish — server SAQLAMAYDI, faqat relay qiladi.
   */
  @SubscribeMessage('secret_message')
  handleSecretMessage(
    client: AuthenticatedWebSocket,
    payload: EncryptedPacket,
  ): void {
    if (!client.userId) {
      return;
    }

    // Rate limit
    const rateResult = this.rateLimiter.check(client.userId);
    if (!rateResult.allowed) {
      this.connectionManager.sendToUser(client.userId, 'error', {
        message: 'Juda ko\'p xabar. Biroz kuting.',
        retryAfterMs: rateResult.retryAfterMs,
      });
      return;
    }

    const result = this.secretSignaling.relayEncryptedMessage(
      client.userId,
      payload,
    );

    if (!result.success) {
      this.connectionManager.sendToUser(client.userId, 'error', { message: result.error });
    }
  }

  /**
   * Secret chat sessiyasini yakunlash.
   */
  @SubscribeMessage('terminate_secret')
  handleTerminateSecret(
    client: AuthenticatedWebSocket,
    payload: { roomId: string },
  ): void {
    if (!client.userId || !payload?.roomId) return;

    this.secretSignaling.terminateSession(client.userId, payload.roomId);

    this.connectionManager.sendToUser(client.userId, 'secret_chat_terminated', {
      roomId: payload.roomId,
      message: 'Maxfiy suhbat yakunlandi',
    });
  }

  // ================================================================
  // UMUMIY EVENTLAR — mark_read, typing, check_online
  // ================================================================

  /**
   * Xabarlarni o'qildi belgilash — room ishtirokchilariga signal.
   */
  @SubscribeMessage('mark_read')
  async handleMarkRead(
    client: AuthenticatedWebSocket,
    payload: { roomId: string; lastReadMessageId: string },
  ): Promise<void> {
    if (!client.userId || !payload?.roomId || !payload?.lastReadMessageId) return;

    const room = await this.getRoomParticipants(payload.roomId);

    if (!room || !room.participants.includes(client.userId)) return;

    // sendToRoom with excludeUserId — yuboruvchiga o'ziga qaytarmaslik
    this.connectionManager.sendToRoom(
      room.participants,
      'messages_read',
      {
        roomId: payload.roomId,
        readBy: client.userId,
        lastReadMessageId: payload.lastReadMessageId,
      },
      client.userId,
    );
  }

  /**
   * Yozmoqda... indikatori — ThrottleBuffer orqali batch yuborish.
   *
   * 300K CCU optimizatsiya:
   * - Eski: har keystroke → DB lookup → N ta send() = O(n) per keystroke
   * - Yangi: keystroke → ThrottleBuffer → 500ms oyna → 1 ta batch send
   * - Natija: 10 keystroke/500ms → 1 ta send (90% kam tarmoq trafigi)
   */
  @SubscribeMessage('typing')
  async handleTyping(
    client: AuthenticatedWebSocket,
    payload: { roomId: string; isTyping: boolean },
  ): Promise<void> {
    if (!client.userId || !payload?.roomId) return;

    const room = await this.getRoomParticipants(payload.roomId);

    if (!room || !room.participants.includes(client.userId)) return;

    // ThrottleBuffer orqali — har bir recipient uchun 500ms oynada to'plash
    for (const participantId of room.participants) {
      if (participantId !== client.userId) {
        this.throttleBuffer.bufferTyping(participantId, {
          roomId: payload.roomId,
          userId: client.userId,
          isTyping: payload.isTyping,
        });
      }
    }
  }

  /**
   * Foydalanuvchilar online holatini tekshirish — ThrottleBuffer orqali batch javob.
   *
   * 300K CCU optimizatsiya:
   * - Eski: client har 5s da 100 userId so'radi → darhol 100 ta isOnline()
   * - Yangi: so'rovlar 500ms oynada to'planadi → deduplicate → 1 ta batch javob
   * - Natija: 3 so'rov/500ms → 1 ta javob (67% kam overhead)
   * - Limit: 50 userId per request (100→50 qisqartirildi)
   */
  @SubscribeMessage('check_online')
  handleCheckOnline(
    client: AuthenticatedWebSocket,
    payload: { userIds: string[] },
  ): void {
    if (!client.userId || !payload?.userIds) return;

    // 50 ta limit (100→50 qisqartirildi — 300K CCU uchun)
    const ids = payload.userIds.slice(0, 50);

    // ThrottleBuffer orqali — 500ms oynada to'plash va deduplicate
    this.throttleBuffer.bufferOnlineCheck(client.userId, ids);
  }

  // ================================================================
  // YORDAMCHI METODLAR
  // ================================================================

  /**
   * Xavfsiz xabar yuborish — MessagePack orqali ConnectionManager.
   *
   * ⚠️ Bu metod faqat FALLBACK sifatida qoldi.
   * Asosiy yuborish — connectionManager.sendToUser() orqali (MessagePack).
   * safeSend faqat client.userId mavjud bo'lmagan holatlar uchun.
   */
  private safeSend(
    client: AuthenticatedWebSocket,
    event: string,
    data: unknown,
  ): void {
    if (client.userId) {
      this.connectionManager.sendToUser(client.userId, event, data);
    }
  }
}
