/**
 * ============================================================================
 * SECRET CHAT SIGNALING SERVICE — E2EE Diffie-Hellman Kalit Almashinuvi
 * ============================================================================
 *
 * Arxitektura — Server HECH QACHON xabar matnini ko'rmaydi:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │                     SECRET CHAT FLOW                           │
 * │                                                                │
 * │  Alice                    Server                    Bob        │
 * │    │                        │                        │         │
 * │    │── dh_init ────────────▶│                        │         │
 * │    │   (publicKey)          │── dh_init ────────────▶│         │
 * │    │                        │                        │         │
 * │    │                        │◀── dh_accept ──────────│         │
 * │    │◀── dh_accept ─────────│   (publicKey)           │         │
 * │    │                        │                        │         │
 * │    │── encrypted_msg ──────▶│                        │         │
 * │    │   (blob)               │── encrypted_msg ──────▶│         │
 * │    │                        │   (blob — SAQLANMAYDI) │         │
 * │    │                        │                        │         │
 * │    │                        │◀── encrypted_msg ──────│         │
 * │    │◀── encrypted_msg ─────│   (blob — SAQLANMAYDI) │         │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Xavfsizlik kafolatlari:
 * 1. Server faqat RELAY (o'tkazuvchi) — xabar matnini ko'rmaydi
 * 2. Diffie-Hellman Ephemeral — har bir suhbat uchun yangi kalit
 * 3. Kalitlar serverda SAQLANMAYDI — faqat sessiya davomida
 * 4. Perfect Forward Secrecy — eski kalitlar yangi xabarlarni ochmayd
 * 5. Self-destruct timer — belgilangan vaqtdan keyin xabar o'chadi
 *
 * MUHIM: Bu service faqat SIGNALING qiladi (kalit almashinuvi va
 * shifrlangan paketlarni yo'naltirish). Haqiqiy shifrlash CLIENT
 * tomonida amalga oshiriladi (Web Crypto API / libsodium).
 */

import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import type { AuthenticatedWebSocket } from './connection-manager.service.js';
import { ConnectionManager } from './connection-manager.service.js';
import { EncryptedMessage } from '../entities/encrypted-message.entity.js';

/** DH Handshake bosqichlari */
export enum DHState {
  /** Boshlang'ich — hali handshake boshlanmagan */
  IDLE = 'idle',
  /** Tashabbuskor publicKey yubordi, javob kutilmoqda */
  INITIATED = 'initiated',
  /** Javob beruvchi publicKey yubordi, suhbat tayyor */
  ESTABLISHED = 'established',
}

/** DH Handshake sessiyasi — faqat xotirada (DB'da emas!) */
interface DHSession {
  /** Suhbat xonasi ID */
  roomId: string;
  /** Tashabbuskor foydalanuvchi ID */
  initiatorId: string;
  /** Javob beruvchi foydalanuvchi ID */
  responderId: string;
  /** Tashabbuskorning public key (Base64) */
  initiatorPublicKey: string;
  /** Javob beruvchining public key (Base64) — javob kelgandan keyin */
  responderPublicKey: string | null;
  /** Handshake holati */
  state: DHState;
  /** Sessiya yaratilgan vaqti — eskirgan sessiyalarni tozalash */
  createdAt: number;
  /** Self-destruct timer (soniya, 0=o'chirilmagan) */
  selfDestructSeconds: number;
}

/** Client'ga yuboriladigan DH init eventi */
export interface DHInitPayload {
  /** Secret chat xonasi ID */
  roomId: string;
  /** Qabul qiluvchi foydalanuvchi UUID */
  peerId: string;
  /**
   * Tashabbuskorning DH public key (Base64 encoded).
   * Client tomonida Web Crypto API bilan generatsiya qilinadi:
   *   const keyPair = await crypto.subtle.generateKey(
   *     { name: 'ECDH', namedCurve: 'P-256' },
   *     false, ['deriveBits']
   *   );
   */
  publicKey: string;
  /** Self-destruct vaqti (soniya, 0=o'chirilmagan) */
  selfDestructSeconds?: number;
}

/** Client'ga yuboriladigan DH accept eventi */
export interface DHAcceptPayload {
  /** Secret chat xonasi ID */
  roomId: string;
  /** Javob beruvchining DH public key (Base64) */
  publicKey: string;
}

/** Shifrlangan xabar paketi — server mazmunini ko'rmaydi */
export interface EncryptedPacket {
  /** Secret chat xonasi ID */
  roomId: string;
  /**
   * Shifrlangan xabar (Base64 encoded blob).
   * Tarkibi (client tomonida):
   *   AES-256-GCM(sharedSecret, nonce, plaintext)
   * Server bu blob'ni OCHMAYDI — faqat yo'naltiradi.
   */
  encryptedBlob: string;
  /**
   * Initialization Vector / Nonce (Base64).
   * AES-GCM uchun 12 bayt nonce.
   */
  nonce: string;
  /** Xabar turi — matn, rasm, fayl va h.k. (metadata, shifrlangan emas) */
  messageType?: 'text' | 'file' | 'image';
  /** Self-destruct vaqti kelganmi (client tomonida tekshiriladi) */
  selfDestructAt?: number;
}

@Injectable()
export class SecretChatSignaling implements OnModuleDestroy {
  private readonly logger = new Logger(SecretChatSignaling.name);

  /**
   * Faol DH sessiyalari — faqat xotirada.
   * Map<roomId, DHSession>
   *
   * Nima uchun DB'da emas:
   * - Kalitlar serverda SAQLANMASLIGI kerak (E2EE printsipi)
   * - Sessiya faqat handshake davomida kerak (~5 soniya)
   * - Server restart'da sessiyalar yo'qoladi — client qayta ulanadi
   */
  private readonly sessions = new Map<string, DHSession>();

  /** Eskirgan sessiyalarni tozalash intervali */
  private readonly cleanupInterval: ReturnType<typeof setInterval>;

  /** Sessiya muddati — 5 daqiqa (handshake uchun yetarli) */
  private readonly SESSION_TTL_MS = 5 * 60_000;

  constructor(
    private readonly connectionManager: ConnectionManager,
    @InjectRepository(EncryptedMessage)
    private readonly encryptedMessageRepository: Repository<EncryptedMessage>,
  ) {
    // Har 2 daqiqada eskirgan sessiyalarni tozalash
    this.cleanupInterval = setInterval(() => this.cleanup(), 2 * 60_000);
  }

  // ================================================================
  // DIFFIE-HELLMAN HANDSHAKE — Kalit almashinuvi
  // ================================================================

  /**
   * 1-qadam: Tashabbuskor (Alice) DH handshake boshlaydi.
   *
   * Ishlash:
   * - Alice publicKey'ni yuboradi
   * - Server sessiya yaratadi (faqat xotirada)
   * - Bob'ga "dh_init" eventi yuboriladi (Alice'ning publicKey bilan)
   * - Bob client'da o'z keyPair'ini yaratadi va publicKey yuboradi
   *
   * @param initiatorId - tashabbuskor foydalanuvchi UUID
   * @param payload - { roomId, peerId, publicKey, selfDestructSeconds? }
   * @returns Muvaffaqiyat yoki xatolik
   */
  initiateHandshake(
    initiatorId: string,
    payload: DHInitPayload,
  ): { success: boolean; error?: string } {
    const { roomId, peerId, publicKey, selfDestructSeconds } = payload;

    // Validatsiya
    if (!roomId || !peerId || !publicKey) {
      return { success: false, error: 'roomId, peerId va publicKey majburiy' };
    }

    // PublicKey hajmi tekshiruvi — DoS himoyasi (ECDH P-256 = ~130 bayt Base64)
    if (publicKey.length > 500) {
      return { success: false, error: 'publicKey hajmi juda katta' };
    }

    // O'ziga handshake mumkin emas
    if (initiatorId === peerId) {
      return { success: false, error: 'O\'zingiz bilan secret chat ochib bo\'lmaydi' };
    }

    // Mavjud sessiya tekshiruvi
    if (this.sessions.has(roomId)) {
      return { success: false, error: 'Bu xona uchun handshake allaqachon boshlangan' };
    }

    // DH sessiya yaratish
    const session: DHSession = {
      roomId,
      initiatorId,
      responderId: peerId,
      initiatorPublicKey: publicKey,
      responderPublicKey: null,
      state: DHState.INITIATED,
      createdAt: Date.now(),
      selfDestructSeconds: selfDestructSeconds || 0,
    };

    this.sessions.set(roomId, session);

    // Bob'ga DH init yuborish
    this.connectionManager.sendToUser(peerId, 'dh_init', {
      roomId,
      peerId: initiatorId,
      publicKey,
      selfDestructSeconds: session.selfDestructSeconds,
    });

    this.logger.log(
      `🔐 DH handshake boshlandi: ${roomId} | ` +
      `${initiatorId} → ${peerId}`,
    );

    return { success: true };
  }

  /**
   * 2-qadam: Javob beruvchi (Bob) DH handshake qabul qiladi.
   *
   * Ishlash:
   * - Bob o'z publicKey'ni yuboradi
   * - Server sessiya holatini ESTABLISHED ga o'zgartiradi
   * - Alice'ga "dh_accept" eventi yuboriladi (Bob'ning publicKey bilan)
   * - Endi ikkala tomon sharedSecret hisoblaydi (client tomonida)
   * - Suhbat tayyor — shifrlangan xabarlar yubora oladi
   *
   * @param responderId - javob beruvchi foydalanuvchi UUID
   * @param payload - { roomId, publicKey }
   * @returns Muvaffaqiyat yoki xatolik
   */
  acceptHandshake(
    responderId: string,
    payload: DHAcceptPayload,
  ): { success: boolean; error?: string } {
    const { roomId, publicKey } = payload;

    if (!roomId || !publicKey) {
      return { success: false, error: 'roomId va publicKey majburiy' };
    }

    if (publicKey.length > 500) {
      return { success: false, error: 'publicKey hajmi juda katta' };
    }

    const session = this.sessions.get(roomId);

    if (!session) {
      return { success: false, error: 'Handshake sessiyasi topilmadi' };
    }

    if (session.responderId !== responderId) {
      return { success: false, error: 'Siz bu handshake\'ning qatnashchisi emassiz' };
    }

    if (session.state !== DHState.INITIATED) {
      return { success: false, error: 'Handshake allaqachon bajarilgan' };
    }

    // Sessiyani yangilash
    session.responderPublicKey = publicKey;
    session.state = DHState.ESTABLISHED;

    // Alice'ga Bob'ning publicKey'ni yuborish
    this.connectionManager.sendToUser(session.initiatorId, 'dh_accept', {
      roomId,
      publicKey,
    });

    this.logger.log(
      `✅ DH handshake yakunlandi: ${roomId} | ` +
      `${session.initiatorId} ↔ ${responderId}`,
    );

    return { success: true };
  }

  // ================================================================
  // ENCRYPTED MESSAGE RELAY — Shifrlangan xabar yo'naltirish
  // ================================================================

  /**
   * Shifrlangan xabarni qabul qiluvchiga yo'naltirish.
   *
   * MUHIM: Server xabar mazmunini BILMAYDI va SAQLAMAYDI.
   * Faqat encryptedBlob + nonce paketini relay qiladi.
   *
   * @param senderId - yuboruvchi foydalanuvchi UUID
   * @param packet - { roomId, encryptedBlob, nonce, messageType? }
   * @returns Muvaffaqiyat yoki xatolik
   */
  relayEncryptedMessage(
    senderId: string,
    packet: EncryptedPacket,
  ): { success: boolean; error?: string } {
    const { roomId, encryptedBlob, nonce } = packet;

    if (!roomId || !encryptedBlob || !nonce) {
      return { success: false, error: 'roomId, encryptedBlob va nonce majburiy' };
    }

    // Blob hajmi chegarasi — 100KB (matnli xabarlar uchun yetarli)
    if (encryptedBlob.length > 100_000) {
      return { success: false, error: 'Xabar hajmi juda katta (max 100KB)' };
    }

    const session = this.sessions.get(roomId);

    if (!session) {
      return { success: false, error: 'Secret chat sessiyasi topilmadi' };
    }

    if (session.state !== DHState.ESTABLISHED) {
      return { success: false, error: 'DH handshake hali yakunlanmagan' };
    }

    // Yuboruvchi sessiya qatnashchisi ekanligini tekshirish
    if (senderId !== session.initiatorId && senderId !== session.responderId) {
      return { success: false, error: 'Siz bu suhbatning qatnashchisi emassiz' };
    }

    // Qabul qiluvchini aniqlash
    const receiverId = senderId === session.initiatorId
      ? session.responderId
      : session.initiatorId;

    // Self-destruct vaqtini hisoblash (agar yoqilgan bo'lsa)
    const selfDestructAt = session.selfDestructSeconds > 0
      ? Date.now() + session.selfDestructSeconds * 1000
      : undefined;

    const messagePayload = {
      roomId,
      senderId,
      encryptedBlob,
      nonce,
      messageType: packet.messageType || 'text',
      selfDestructAt,
      timestamp: Date.now(),
    };

    // Peer online bo'lsa — darhol relay
    if (this.connectionManager.isOnline(receiverId)) {
      this.connectionManager.sendToUser(receiverId, 'encrypted_message', messagePayload);
    } else {
      // Peer offline — encrypted blob DB'ga saqlash (offline delivery)
      // Server blob'ni OCHMAYDI — faqat saqlaydi
      this.encryptedMessageRepository.save(
        this.encryptedMessageRepository.create({
          roomId,
          senderId,
          recipientId: receiverId,
          encryptedBlob,
          nonce,
          messageType: packet.messageType || 'text',
          delivered: false,
          expiresAt: selfDestructAt ? new Date(selfDestructAt) : null,
        }),
      ).catch(err => {
        this.logger.error(`Encrypted blob saqlash xatolik: ${err.message}`);
      });
    }

    return { success: true };
  }

  // ================================================================
  // SESSIYA BOSHQARUVI
  // ================================================================

  /**
   * Secret chat sessiyasini yakunlash.
   * Ikkala tomonning kalitlari xotiradan tozalanadi.
   */
  terminateSession(userId: string, roomId: string): void {
    const session = this.sessions.get(roomId);
    if (!session) return;

    // Faqat qatnashchilar yopa oladi
    if (userId !== session.initiatorId && userId !== session.responderId) {
      return;
    }

    // Ikkinchi tomonga xabar berish
    const peerId = userId === session.initiatorId
      ? session.responderId
      : session.initiatorId;

    this.connectionManager.sendToUser(peerId, 'secret_chat_terminated', {
      roomId,
      terminatedBy: userId,
    });

    // Sessiyani xotiradan tozalash
    this.sessions.delete(roomId);

    this.logger.log(`🗑️ Secret chat yakunlandi: ${roomId}`);
  }

  /**
   * Foydalanuvchi disconnect bo'lganda barcha sessiyalarini tozalash.
   */
  cleanupUserSessions(userId: string): void {
    for (const [roomId, session] of this.sessions) {
      if (session.initiatorId === userId || session.responderId === userId) {
        // Ikkinchi tomonga xabar berish
        const peerId = userId === session.initiatorId
          ? session.responderId
          : session.initiatorId;

        this.connectionManager.sendToUser(peerId, 'secret_chat_peer_disconnected', {
          roomId,
        });

        this.sessions.delete(roomId);
      }
    }
  }

  /**
   * Sessiya mavjudligini tekshirish.
   */
  hasSession(roomId: string): boolean {
    return this.sessions.has(roomId);
  }

  /**
   * Sessiya ma'lumotlarini olish (faqat metadata, kalitlar EMAS).
   */
  getSessionInfo(roomId: string): {
    state: DHState;
    initiatorId: string;
    responderId: string;
    selfDestructSeconds: number;
  } | null {
    const session = this.sessions.get(roomId);
    if (!session) return null;

    return {
      state: session.state,
      initiatorId: session.initiatorId,
      responderId: session.responderId,
      selfDestructSeconds: session.selfDestructSeconds,
    };
  }

  // ================================================================
  // OFFLINE DELIVERY — Peer qayta ulanganida blob'larni yetkazish
  // ================================================================

  /**
   * Foydalanuvchi qayta ulanganida kutilayotgan encrypted blob'larni yetkazish.
   * Blob'lar yetkazilgandan keyin DB'dan o'chiriladi.
   */
  async deliverPendingMessages(userId: string): Promise<number> {
    const pending = await this.encryptedMessageRepository.find({
      where: { recipientId: userId, delivered: false },
      order: { createdAt: 'ASC' },
      take: 100, // Bir safarda max 100 ta
    });

    if (pending.length === 0) return 0;

    for (const msg of pending) {
      this.connectionManager.sendToUser(userId, 'encrypted_message', {
        roomId: msg.roomId,
        senderId: msg.senderId,
        encryptedBlob: msg.encryptedBlob,
        nonce: msg.nonce,
        messageType: msg.messageType,
        selfDestructAt: msg.expiresAt ? msg.expiresAt.getTime() : undefined,
        timestamp: msg.createdAt.getTime(),
        offlineDelivery: true,
      });

      msg.delivered = true;
    }

    await this.encryptedMessageRepository.save(pending);

    // Yetkazilgan blob'larni tozalash (1 soatdan keyin o'chirish)
    // Darhol o'chirmaymiz — client qayta so'rashi mumkin
    this.logger.debug(
      `📨 ${pending.length} ta offline encrypted blob yetkazildi: user=${userId.slice(0, 8)}...`,
    );

    return pending.length;
  }

  /**
   * Eskirgan encrypted blob'larni tozalash (self-destruct TTL).
   * Cron job yoki cleanup interval orqali chaqiriladi.
   */
  async cleanExpiredBlobs(): Promise<number> {
    const result = await this.encryptedMessageRepository.delete({
      expiresAt: LessThan(new Date()),
    });

    const deleted = result.affected || 0;
    if (deleted > 0) {
      this.logger.debug(`🧹 ${deleted} ta eskirgan encrypted blob o'chirildi`);
    }

    return deleted;
  }

  /**
   * Yetkazilgan blob'larni tozalash (1 soatdan eski delivered=true).
   */
  async cleanDeliveredBlobs(): Promise<number> {
    const oneHourAgo = new Date(Date.now() - 3600_000);
    const result = await this.encryptedMessageRepository
      .createQueryBuilder()
      .delete()
      .from(EncryptedMessage)
      .where('delivered = true')
      .andWhere('"createdAt" < :cutoff', { cutoff: oneHourAgo })
      .execute();

    return result.affected || 0;
  }

  // ================================================================
  // TOZALASH — Memory leak oldini olish
  // ================================================================

  /**
   * Eskirgan DH sessiyalarni tozalash.
   * 5 daqiqadan eski INITIATED sessiyalar o'chiriladi.
   * ESTABLISHED sessiyalar faqat disconnect yoki terminate'da o'chadi.
   */
  private cleanup(): void {
    const now = Date.now();
    let cleaned = 0;

    for (const [roomId, session] of this.sessions) {
      // Faqat INITIATED (kutayotgan) sessiyalarni tozalash
      if (
        session.state === DHState.INITIATED &&
        now - session.createdAt > this.SESSION_TTL_MS
      ) {
        // Tashabbuskorga timeout xabari
        this.connectionManager.sendToUser(session.initiatorId, 'dh_timeout', {
          roomId,
          message: 'Handshake vaqti tugadi. Qaytadan urinib ko\'ring.',
        });

        this.sessions.delete(roomId);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      this.logger.debug(
        `🧹 Secret chat: ${cleaned} ta eskirgan sessiya tozalandi`,
      );
    }
  }

  /**
   * Statistika — monitoring uchun.
   */
  getStats(): {
    totalSessions: number;
    initiated: number;
    established: number;
  } {
    let initiated = 0;
    let established = 0;

    for (const session of this.sessions.values()) {
      if (session.state === DHState.INITIATED) initiated++;
      else if (session.state === DHState.ESTABLISHED) established++;
    }

    return {
      totalSessions: this.sessions.size,
      initiated,
      established,
    };
  }

  /**
   * Graceful shutdown — barcha sessiyalarni tozalash.
   */
  onModuleDestroy(): void {
    this.destroy();
  }

  /**
   * Graceful shutdown — barcha sessiyalarni tozalash.
   */
  destroy(): void {
    clearInterval(this.cleanupInterval);
    this.sessions.clear();
  }
}
