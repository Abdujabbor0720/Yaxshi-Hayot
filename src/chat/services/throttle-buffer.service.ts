/**
 * ============================================================================
 * THROTTLE BUFFER — Yuqori chastotali eventlar uchun batching (300K CCU)
 * ============================================================================
 *
 * Muammo:
 * - typing event = har bir tugma bosilishida 1 ta event → 300K user × 3 msg/s = 900K event/s
 * - check_online = har 5s da 100 ta userId tekshiruvi = ajralgan 100 ta send()
 * - Bu server CPU va tarmoqni buzadi
 *
 * Yechim — Throttle Buffer:
 * - Eventlarni 500ms oyna ichida to'playdi
 * - Oyna tugaganda 1 ta batch xabar sifatida yuboradi
 * - typing: 10 ta keystroke → 1 ta "typing_batch" event
 * - check_online: 5 ta so'rov → 1 ta "online_batch" response
 *
 * Natija:
 * - ~90% kam send() chaqiruvi
 * - ~90% kam tarmoq paketlari
 * - CPU overhead minimal (Map + setTimeout)
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  Event 1 ──┐                                                    │
 * │  Event 2 ──┤→ [Buffer Map] ──500ms──→ [Batch Send] → Client     │
 * │  Event 3 ──┘                                                    │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';

/** Typing event — buffer'da to'planadigan ma'lumot */
export interface TypingEvent {
  roomId: string;
  userId: string;
  isTyping: boolean;
}

/** Online check so'rovi — buffer'da to'planadigan ma'lumot */
export interface OnlineCheckRequest {
  requesterId: string;
  userIds: string[];
}

/** Batch callback turi */
type TypingFlushCallback = (recipientId: string, events: TypingEvent[]) => void;
type OnlineFlushCallback = (requesterId: string, userIds: string[]) => void;

@Injectable()
export class ThrottleBuffer implements OnModuleDestroy {
  private readonly logger = new Logger(ThrottleBuffer.name);

  /** Flush oyna davomiyligi (ms) */
  private readonly FLUSH_INTERVAL_MS = 500;

  // ================================================================
  // TYPING BUFFER — roomId:recipientId → TypingEvent[]
  // ================================================================

  /**
   * Typing eventlar bufferi.
   * Key: `${recipientId}` — har bir qabul qiluvchi uchun alohida buffer.
   * Value: TypingEvent[] — to'plangan typing eventlar.
   */
  private readonly typingBuffer = new Map<string, TypingEvent[]>();
  private readonly typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private typingFlushCallback: TypingFlushCallback | null = null;

  // ================================================================
  // ONLINE CHECK BUFFER — requesterId → userIds[]
  // ================================================================

  /**
   * Online check so'rovlar bufferi.
   * Key: requesterId — kim so'ramoqda.
   * Value: userIds[] — kimlarni tekshirish kerak (deduplicated).
   */
  private readonly onlineBuffer = new Map<string, Set<string>>();
  private readonly onlineTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private onlineFlushCallback: OnlineFlushCallback | null = null;

  // ================================================================
  // SETUP — Callback'larni sozlash
  // ================================================================

  /**
   * Typing buffer flush callback — ChatGateway chaqiradi.
   * Buffer to'lganda shu callback orqali batch yuboriladi.
   */
  setTypingFlushCallback(callback: TypingFlushCallback): void {
    this.typingFlushCallback = callback;
  }

  /**
   * Online check flush callback — ChatGateway chaqiradi.
   */
  setOnlineFlushCallback(callback: OnlineFlushCallback): void {
    this.onlineFlushCallback = callback;
  }

  // ================================================================
  // TYPING — Buffer'ga qo'shish
  // ================================================================

  /**
   * Typing eventni buffer'ga qo'shish.
   * 500ms ichida to'plangan eventlar bitta batch sifatida yuboriladi.
   *
   * Deduplication: bir xil userId + roomId uchun faqat oxirgi holat saqlanadi.
   *
   * @param recipientId — Kimga yuboriladi (xona ishtirokchisi)
   * @param event — Typing event ma'lumotlari
   */
  bufferTyping(recipientId: string, event: TypingEvent): void {
    let events = this.typingBuffer.get(recipientId);

    if (!events) {
      events = [];
      this.typingBuffer.set(recipientId, events);
    }

    // Deduplication — bir xil user+room uchun oxirgi holatni saqlash
    const existingIdx = events.findIndex(
      e => e.userId === event.userId && e.roomId === event.roomId,
    );
    if (existingIdx >= 0) {
      events[existingIdx] = event;
    } else {
      events.push(event);
    }

    // Timer — 500ms oyna
    if (!this.typingTimers.has(recipientId)) {
      const timer = setTimeout(() => this.flushTyping(recipientId), this.FLUSH_INTERVAL_MS);
      this.typingTimers.set(recipientId, timer);
    }
  }

  /**
   * Typing buffer'ni flush qilish — batch yuborish.
   */
  private flushTyping(recipientId: string): void {
    const events = this.typingBuffer.get(recipientId);
    this.typingBuffer.delete(recipientId);
    this.typingTimers.delete(recipientId);

    if (!events || events.length === 0 || !this.typingFlushCallback) return;

    this.typingFlushCallback(recipientId, events);
  }

  // ================================================================
  // ONLINE CHECK — Buffer'ga qo'shish
  // ================================================================

  /**
   * Online check so'rovni buffer'ga qo'shish.
   * 500ms ichida to'plangan userIds bitta so'rov sifatida qaytariladi.
   *
   * @param requesterId — Kim so'ramoqda
   * @param userIds — Kimlarni tekshirish kerak
   */
  bufferOnlineCheck(requesterId: string, userIds: string[]): void {
    let idSet = this.onlineBuffer.get(requesterId);

    if (!idSet) {
      idSet = new Set<string>();
      this.onlineBuffer.set(requesterId, idSet);
    }

    // Deduplicated qo'shish
    for (const id of userIds) {
      idSet.add(id);
    }

    // Timer — 500ms oyna
    if (!this.onlineTimers.has(requesterId)) {
      const timer = setTimeout(() => this.flushOnline(requesterId), this.FLUSH_INTERVAL_MS);
      this.onlineTimers.set(requesterId, timer);
    }
  }

  /**
   * Online check buffer'ni flush qilish — batch javob yuborish.
   */
  private flushOnline(requesterId: string): void {
    const idSet = this.onlineBuffer.get(requesterId);
    this.onlineBuffer.delete(requesterId);
    this.onlineTimers.delete(requesterId);

    if (!idSet || idSet.size === 0 || !this.onlineFlushCallback) return;

    this.onlineFlushCallback(requesterId, Array.from(idSet));
  }

  // ================================================================
  // CLEANUP — Foydalanuvchi disconnect bo'lganda
  // ================================================================

  /**
   * Foydalanuvchi disconnect bo'lganda buffer'larni tozalash.
   * Memory leak oldini olish.
   */
  cleanupUser(userId: string): void {
    // Typing buffer — bu userId qabul qiluvchi sifatida
    const typingTimer = this.typingTimers.get(userId);
    if (typingTimer) {
      clearTimeout(typingTimer);
      this.typingTimers.delete(userId);
    }
    this.typingBuffer.delete(userId);

    // Online buffer — bu userId so'rovchi sifatida
    const onlineTimer = this.onlineTimers.get(userId);
    if (onlineTimer) {
      clearTimeout(onlineTimer);
      this.onlineTimers.delete(userId);
    }
    this.onlineBuffer.delete(userId);
  }

  // ================================================================
  // LIFECYCLE
  // ================================================================

  onModuleDestroy(): void {
    // Barcha timer'larni tozalash
    for (const timer of this.typingTimers.values()) {
      clearTimeout(timer);
    }
    this.typingTimers.clear();
    this.typingBuffer.clear();

    for (const timer of this.onlineTimers.values()) {
      clearTimeout(timer);
    }
    this.onlineTimers.clear();
    this.onlineBuffer.clear();

    this.logger.log('🧹 ThrottleBuffer resurslar tozalandi');
  }

  /** Monitoring uchun statistika */
  getStats(): { typingBufferSize: number; onlineBufferSize: number } {
    return {
      typingBufferSize: this.typingBuffer.size,
      onlineBufferSize: this.onlineBuffer.size,
    };
  }
}
