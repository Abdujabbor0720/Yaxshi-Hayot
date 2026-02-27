/**
 * ============================================================================
 * O(1) ULANISH BOSHQARUVCHISI — Connection Manager (300K CCU)
 * ============================================================================
 *
 * Nima uchun kerak:
 * - 300K bir vaqtdagi ulanishni O(1) da boshqarish
 * - Foydalanuvchi ID → WebSocket ulanish mapping (tezkor lookup)
 * - Bir foydalanuvchining bir nechta qurilmadan ulanishi (multi-device)
 * - Memory-leak'siz lifecycle boshqaruvi
 *
 * 300K CCU optimizatsiyalar:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  ✅ MessagePack serializatsiya — JSON'dan 60% kam trafik       │
 * │  ✅ Serialize-once — payload 1 marta serializatsiya, N marta send│
 * │  ✅ Backpressure — sekin client'lar uchun paket tashlash        │
 * │  ✅ Slow-consumer tracking — bufferedAmount monitoring          │
 * │  ✅ Priority-based dropping — typing/online tashlanadi, msg yo'q│
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Vaqt murakkabligi:
 * - add(userId, ws)     → O(1) — HashMap + Set
 * - remove(userId, ws)  → O(1) — Set.delete
 * - get(userId)         → O(1) — HashMap lookup
 * - sendToUser()        → O(d) — d = qurilmalar soni (1-3)
 * - sendToRoom()        → O(p*d) — p = participants, d = devices
 * - broadcast(data)     → O(n) — barcha client'larga (muqarrar)
 */

import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { WebSocket } from 'ws';
import { pack } from 'msgpackr';

/** Autentifikatsiya qilingan WebSocket — user ma'lumotlari bilan */
export interface AuthenticatedWebSocket extends WebSocket {
  /** JWT'dan olingan foydalanuvchi ID */
  userId: string;
  /** JWT'dan olingan foydalanuvchi roli */
  userRole: string;
  /** Ulanish vaqti — monitoring uchun */
  connectedAt: number;
  /** Tirik belgi — heartbeat uchun */
  isAlive: boolean;
  /**
   * Sekin consumer belgisi — backpressure uchun.
   * true = non-essential paketlar tashlanadi.
   */
  _slowConsumer?: boolean;
}

/**
 * Xabar prioriteti — backpressure da qaysilar tashlanishini aniqlaydi.
 *
 * HIGH:   Hech qachon tashlanmaydi (message, error, connected)
 * MEDIUM: Faqat juda sekin client'da tashlanadi (message_edited, rooms)
 * LOW:    Sekin client'da darhol tashlanadi (typing, online_status)
 */
export enum MessagePriority {
  HIGH = 'high',
  MEDIUM = 'medium',
  LOW = 'low',
}

/** Event → Priority mapping */
const EVENT_PRIORITY: Record<string, MessagePriority> = {
  // HIGH — hech qachon tashlanmaydi
  new_message: MessagePriority.HIGH,
  connected: MessagePriority.HIGH,
  error: MessagePriority.HIGH,
  room_created: MessagePriority.HIGH,
  secret_message: MessagePriority.HIGH,
  server_shutdown: MessagePriority.HIGH,
  dh_initiated: MessagePriority.HIGH,
  dh_established: MessagePriority.HIGH,
  dh_init: MessagePriority.HIGH,
  dh_accept: MessagePriority.HIGH,

  // MEDIUM — faqat critical backpressure da tashlanadi
  message_edited: MessagePriority.MEDIUM,
  message_deleted: MessagePriority.MEDIUM,
  messages_read: MessagePriority.MEDIUM,
  rooms: MessagePriority.MEDIUM,
  messages: MessagePriority.MEDIUM,
  search_results: MessagePriority.MEDIUM,
  rate_limit_warning: MessagePriority.MEDIUM,

  // LOW — sekin client'da darhol tashlanadi
  user_typing: MessagePriority.LOW,
  online_status: MessagePriority.LOW,
  typing_batch: MessagePriority.LOW,
  online_batch: MessagePriority.LOW,
};

/**
 * Backpressure chegaralari (baytlarda).
 * WebSocket.bufferedAmount — yuborilmagan baytlar soni.
 *
 * SOFT_LIMIT:  LOW prioritet paketlar tashlanadi
 * HARD_LIMIT:  MEDIUM prioritet ham tashlanadi
 */
const BACKPRESSURE_SOFT_LIMIT = 64 * 1024;   // 64KB — LOW tashlanadi
const BACKPRESSURE_HARD_LIMIT = 256 * 1024;  // 256KB — MEDIUM ham tashlanadi

@Injectable()
export class ConnectionManager implements OnModuleDestroy {
  private readonly logger = new Logger(ConnectionManager.name);

  /**
   * userId → Set<WebSocket> mapping.
   * Set.add = O(1), Set.delete = O(1), Set.has = O(1)
   * Duplikat ulanishlarning oldini oladi.
   */
  private readonly connections = new Map<string, Set<AuthenticatedWebSocket>>();

  /** Umumiy ulanishlar soni — O(1) da olish uchun */
  private totalConnections = 0;

  /** Backpressure tufayli tashlangan paketlar soni — monitoring */
  private droppedPackets = 0;

  // ================================================================
  // ASOSIY OPERATSIYALAR — hammasi O(1)
  // ================================================================

  /**
   * Yangi ulanishni ro'yxatga olish.
   * Vaqt murakkabligi: O(1)
   */
  add(userId: string, client: AuthenticatedWebSocket): void {
    let userSockets = this.connections.get(userId);

    if (!userSockets) {
      userSockets = new Set<AuthenticatedWebSocket>();
      this.connections.set(userId, userSockets);
    }

    userSockets.add(client);
    this.totalConnections++;
  }

  /**
   * Ulanishni o'chirish.
   * Vaqt murakkabligi: O(1)
   * MUHIM: Bo'sh Set'lar Map'dan o'chiriladi — memory leak oldini olish.
   */
  remove(userId: string, client: AuthenticatedWebSocket): void {
    const userSockets = this.connections.get(userId);
    if (!userSockets) return;

    userSockets.delete(client);
    this.totalConnections--;

    // Bo'sh Set'ni Map'dan tozalash — GC uchun
    if (userSockets.size === 0) {
      this.connections.delete(userId);
    }
  }

  /**
   * Foydalanuvchining barcha ulanishlarini olish.
   * Vaqt murakkabligi: O(1)
   */
  getByUserId(userId: string): Set<AuthenticatedWebSocket> {
    return this.connections.get(userId) || new Set();
  }

  /**
   * Foydalanuvchi online yoki yo'qligini tekshirish.
   * Vaqt murakkabligi: O(1)
   */
  isOnline(userId: string): boolean {
    const sockets = this.connections.get(userId);
    return sockets !== undefined && sockets.size > 0;
  }

  // ================================================================
  // XABAR YUBORISH — MessagePack + Backpressure
  // ================================================================

  /**
   * Foydalanuvchiga xabar yuborish (barcha qurilmalarga).
   * MessagePack serializatsiya — 1 marta serialize, N marta send.
   * Backpressure — sekin client'da low-priority paketlar tashlanadi.
   *
   * Vaqt murakkabligi: O(d) — d = qurilmalar soni (odatda 1-3)
   */
  sendToUser(userId: string, event: string, data: unknown): void {
    const sockets = this.connections.get(userId);
    if (!sockets || sockets.size === 0) return;

    // Serialize ONCE — barcha socket'larga bir xil buffer yuboriladi
    const payload = this.serializePayload(event, data);
    const priority = EVENT_PRIORITY[event] || MessagePriority.MEDIUM;

    for (const socket of sockets) {
      this.sendWithBackpressure(socket, payload, priority);
    }
  }

  /**
   * Xonaning barcha ishtirokchilariga xabar yuborish.
   * 1 marta serialize, P*D marta send (P=participants, D=devices).
   */
  sendToRoom(participantIds: string[], event: string, data: unknown, excludeUserId?: string): void {
    const payload = this.serializePayload(event, data);
    const priority = EVENT_PRIORITY[event] || MessagePriority.MEDIUM;

    for (const participantId of participantIds) {
      if (participantId === excludeUserId) continue;
      const sockets = this.connections.get(participantId);
      if (!sockets) continue;

      for (const socket of sockets) {
        this.sendWithBackpressure(socket, payload, priority);
      }
    }
  }

  /**
   * Barcha online foydalanuvchilarga xabar yuborish.
   * OGOHLANTIRISH: 300K client'da ~300K send() chaqiruvi.
   * Faqat juda muhim xabarlar uchun ishlating (server_shutdown).
   */
  broadcast(event: string, data: unknown): void {
    const payload = this.serializePayload(event, data);

    for (const [, sockets] of this.connections) {
      for (const socket of sockets) {
        // Broadcast — faqat HIGH priority (hech narsani tashlamaslik)
        this.sendWithBackpressure(socket, payload, MessagePriority.HIGH);
      }
    }
  }

  /**
   * Bir nechta foydalanuvchilarga bir xil xabar yuborish.
   * Oldindan serializatsiyalangan payload bilan (duplicate serialize oldini olish).
   */
  sendPreSerialized(userIds: string[], payload: Buffer, priority: MessagePriority): void {
    for (const userId of userIds) {
      const sockets = this.connections.get(userId);
      if (!sockets) continue;

      for (const socket of sockets) {
        this.sendWithBackpressure(socket, payload, priority);
      }
    }
  }

  // ================================================================
  // SERIALIZATION — MessagePack (JSON'dan 60% kam)
  // ================================================================

  /**
   * Payload'ni MessagePack formatiga serializatsiya qilish.
   * ~60% kam tarmoq trafigi, ~2x tezroq parse.
   *
   * Format: MessagePack({ event, data }) → Buffer
   */
  serializePayload(event: string, data: unknown): Buffer {
    return pack({ event, data });
  }

  // ================================================================
  // BACKPRESSURE — Sekin client'larni boshqarish
  // ================================================================

  /**
   * Backpressure bilan xabar yuborish.
   *
   * Ishlash tartibi:
   * 1. Socket.bufferedAmount tekshirish
   * 2. SOFT_LIMIT oshgan → LOW priority tashlanadi
   * 3. HARD_LIMIT oshgan → MEDIUM priority ham tashlanadi
   * 4. HIGH priority — HECH QACHON tashlanmaydi
   */
  private sendWithBackpressure(
    socket: AuthenticatedWebSocket,
    payload: Buffer,
    priority: MessagePriority,
  ): void {
    if (socket.readyState !== WebSocket.OPEN) return;

    const buffered = socket.bufferedAmount || 0;

    // Backpressure tekshirish
    if (buffered > BACKPRESSURE_HARD_LIMIT) {
      // HARD limit — faqat HIGH priority o'tkaziladi
      if (priority !== MessagePriority.HIGH) {
        this.droppedPackets++;
        socket._slowConsumer = true;
        return;
      }
    } else if (buffered > BACKPRESSURE_SOFT_LIMIT) {
      // SOFT limit — LOW priority tashlanadi
      if (priority === MessagePriority.LOW) {
        this.droppedPackets++;
        socket._slowConsumer = true;
        return;
      }
    } else if (socket._slowConsumer && buffered < BACKPRESSURE_SOFT_LIMIT / 2) {
      // Buffer tozalandi — slow consumer belgisini olib tashlash
      socket._slowConsumer = false;
    }

    try {
      socket.send(payload);
    } catch {
      // Client allaqachon yopilgan
    }
  }

  // ================================================================
  // MONITORING VA STATISTIKA — O(1)
  // ================================================================

  /** Umumiy ulanishlar soni — O(1) */
  getTotalConnections(): number {
    return this.totalConnections;
  }

  /** Noyob online foydalanuvchilar soni — O(1) */
  getUniqueUsers(): number {
    return this.connections.size;
  }

  /** Monitoring dashboard uchun statistika */
  getStats(): {
    totalConnections: number;
    uniqueUsers: number;
    avgConnectionsPerUser: number;
    droppedPackets: number;
  } {
    const uniqueUsers = this.connections.size;
    return {
      totalConnections: this.totalConnections,
      uniqueUsers,
      avgConnectionsPerUser:
        uniqueUsers > 0 ? this.totalConnections / uniqueUsers : 0,
      droppedPackets: this.droppedPackets,
    };
  }

  // ================================================================
  // LIFECYCLE
  // ================================================================

  /** Graceful shutdown lifecycle hook. */
  onModuleDestroy(): void {
    this.disconnectAll();
  }

  /** Barcha ulanishlarni majburiy uzish — graceful shutdown uchun. */
  disconnectAll(): void {
    for (const [, sockets] of this.connections) {
      for (const socket of sockets) {
        socket.close(1001, 'Server shutting down');
      }
    }
    this.connections.clear();
    this.totalConnections = 0;

    this.logger.log('🔌 Barcha ulanishlar yopildi');
  }
}
