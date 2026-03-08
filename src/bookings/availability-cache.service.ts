/**
 * ============================================================================
 * AVAILABILITY CACHE SERVICE — Redis Hash Asosidagi Mavjudlik Matritsasi
 * ============================================================================
 *
 * Muammo:
 *   Har bir "bo'sh vaqt bormi?" so'rovi uchun DB'ga SELECT yuborish
 *   200K CCU da juda qimmat (~10-50ms har biri).
 *
 * Yechim:
 *   Redis Hash orqali stadion+sana bo'yicha BARCHA vaqt oynalarini
 *   bitta kalitda saqlash. Tekshirish ~0.1ms (DB: ~10-50ms).
 *
 * Kalit formati:
 *   avail:{stadiumId}:{YYYY-MM-DD}
 *
 * Hash maydonlari:
 *   "09:00" → "0"  (AVAILABLE)
 *   "10:00" → "1"  (HOLD)
 *   "11:00" → "2"  (BOOKED)
 *
 * Status kodlari:
 *   0 = AVAILABLE (bo'sh — band qilish mumkin)
 *   1 = HOLD      (PENDING bron — band qilishga ruxsat yo'q)
 *   2 = BOOKED    (tasdiqlangan — band)
 *
 * TTL: 5 daqiqa (300s) — stale data minimallashtiriladi.
 * Invalidation: booking status o'zgarganda maqsadli tozalanadi.
 *
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  avail:{stadiumId}:{2025-03-15}                                 │
 * │  ┌──────────┬──────────┬──────────┬──────────┬──────────┐      │
 * │  │ 09:00→0  │ 10:00→2  │ 11:00→0  │ 12:00→1  │ 13:00→0  │    │
 * │  └──────────┴──────────┴──────────┴──────────┴──────────┘      │
 * │                                                                 │
 * │  HGET avail:abc:2025-03-15 09:00 → "0" (AVAILABLE) ~0.1ms     │
 * │  HGETALL avail:abc:2025-03-15    → {09:00:0,...}    ~0.2ms    │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { Injectable, Inject, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { TimeSlot, TimeSlotStatus } from './entities/time-slot.entity.js';

/** Redis Hash'dagi status kodi */
const STATUS_CODE: Record<TimeSlotStatus, string> = {
  [TimeSlotStatus.AVAILABLE]: '0',
  [TimeSlotStatus.HOLD]: '1',
  [TimeSlotStatus.BOOKED]: '2',
};

const CODE_TO_STATUS: Record<string, TimeSlotStatus> = {
  '0': TimeSlotStatus.AVAILABLE,
  '1': TimeSlotStatus.HOLD,
  '2': TimeSlotStatus.BOOKED,
};

/** Availability matritsasi — bitta vaqt oynasi */
export interface SlotAvailability {
  startTime: string;
  endTime: string;
  status: TimeSlotStatus;
}

/** Kunlik availability — stadion+sana uchun barcha slotlar */
export interface DayAvailability {
  stadiumId: string;
  date: string;
  slots: SlotAvailability[];
  fromCache: boolean;
}

/** Availability Matrix TTL — 5 daqiqa */
const AVAIL_TTL_SECONDS = 300;

/** Redis kalit prefiksi */
const AVAIL_PREFIX = 'avail';

@Injectable()
export class AvailabilityCacheService {
  private readonly logger = new Logger(AvailabilityCacheService.name);

  /** Native Redis client — HSET/HGETALL/HDEL uchun */
  private _redisClient: any = null;

  constructor(
    @InjectRepository(TimeSlot)
    private readonly timeSlotRepository: Repository<TimeSlot>,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) {
    this.initRedisClient();
  }

  // ================================================================
  // REDIS CLIENT INIT
  // ================================================================

  private initRedisClient(): void {
    try {
      const store = (this.cacheManager as any).store;
      this._redisClient = store?.client ?? null;
    } catch {
      this._redisClient = null;
    }
  }

  private get redis(): any {
    if (!this._redisClient) {
      this.initRedisClient();
    }
    return this._redisClient;
  }

  // ================================================================
  // CACHE KEY BUILDER
  // ================================================================

  /**
   * Redis Hash kalit yaratish.
   * Format: avail:{stadiumId}:{YYYY-MM-DD}
   */
  private buildKey(stadiumId: string, date: string): string {
    return `${AVAIL_PREFIX}:${stadiumId}:${date}`;
  }

  // ================================================================
  // GET AVAILABILITY — Kesh → DB (cache-aside)
  // ================================================================

  /**
   * Stadion+sana uchun barcha vaqt oynalarini olish.
   *
   * 1. Redis HGETALL bilan keshdan olishga harakat
   * 2. Kesh bo'sh bo'lsa → DB dan olish → keshga yozish
   *
   * @returns DayAvailability — barcha slotlar va ularning holatlari
   */
  async getDayAvailability(
    stadiumId: string,
    date: string,
  ): Promise<DayAvailability> {
    const key = this.buildKey(stadiumId, date);

    // === 1. Redis Hash dan olish ===
    try {
      if (this.redis?.hGetAll) {
        const cached: Record<string, string> = await this.redis.hGetAll(key);

        if (cached && Object.keys(cached).length > 0) {
          const slots = this.parseHashToSlots(cached);
          return {
            stadiumId,
            date,
            slots,
            fromCache: true,
          };
        }
      }
    } catch (err: any) {
      this.logger.debug(`Redis HGETALL xatosi (${key}): ${err.message}`);
    }

    // === 2. DB dan olish ===
    return this.loadAndCacheAvailability(stadiumId, date);
  }

  /**
   * Bitta vaqt oynasining holatini tekshirish.
   *
   * Tezkor tekshirish — faqat bitta HGET (~0.1ms).
   * Agar keshda bo'lmasa, to'liq kunlik availability yuklanadi.
   *
   * @returns TimeSlotStatus yoki null (vaqt oynasi mavjud emas)
   */
  async getSlotStatus(
    stadiumId: string,
    date: string,
    startTime: string,
  ): Promise<TimeSlotStatus | null> {
    const key = this.buildKey(stadiumId, date);

    // Redis HGET — bitta maydon
    try {
      if (this.redis?.hGet) {
        const code = await this.redis.hGet(key, startTime);
        if (code !== null && code !== undefined) {
          return CODE_TO_STATUS[code] ?? null;
        }
      }
    } catch {
      // Redis xatosi — DB dan olish
    }

    // Kesh bo'sh — to'liq kunlik yuklab, keyin javob qaytarish
    const dayAvail = await this.loadAndCacheAvailability(stadiumId, date);
    const slot = dayAvail.slots.find((s) => s.startTime === startTime);
    return slot?.status ?? null;
  }

  /**
   * Bir nechta stadionlar uchun berilgan sana+vaqtda
   * AVAILABLE slotlar borligini tekshirish (batch).
   *
   * advancedSearch availability filter uchun — DB subquery o'rniga
   * Redis keshdan tekshirish.
   *
   * @returns Set<stadiumId> — bo'sh vaqt mavjud stadionlar
   */
  async filterAvailableStadiums(
    stadiumIds: string[],
    date: string,
    startTime: string,
    endTime: string,
  ): Promise<Set<string>> {
    const available = new Set<string>();

    if (!this.redis?.hGetAll) {
      // Redis yo'q — filter qilinmaydi (DB subquery ishlaydi)
      return new Set(stadiumIds);
    }

    // Pipeline bilan barcha stadionlarni bir round-trip da tekshirish
    try {
      if (this.redis.multi) {
        const pipeline = this.redis.multi();
        for (const sid of stadiumIds) {
          pipeline.hGetAll(this.buildKey(sid, date));
        }

        const results = await pipeline.exec();

        for (let i = 0; i < stadiumIds.length; i++) {
          const hashData = results[i] as Record<string, string> | null;
          if (!hashData || Object.keys(hashData).length === 0) {
            // Keshda yo'q — DB dan tekshirish kerak, optimistik qo'shamiz
            available.add(stadiumIds[i]);
            continue;
          }

          // Berilgan vaqt oralig'ida AVAILABLE slot bormi?
          const hasAvailable = Object.entries(hashData).some(
            ([slotStart, code]) =>
              code === STATUS_CODE[TimeSlotStatus.AVAILABLE] &&
              slotStart >= startTime &&
              slotStart < endTime,
          );

          if (hasAvailable) {
            available.add(stadiumIds[i]);
          }
        }
      } else {
        // Pipeline yo'q — ketma-ket tekshirish
        for (const sid of stadiumIds) {
          const hashData = await this.redis.hGetAll(this.buildKey(sid, date));
          if (!hashData || Object.keys(hashData).length === 0) {
            available.add(sid);
            continue;
          }

          const hasAvailable = Object.entries(hashData).some(
            ([slotStart, code]) =>
              code === STATUS_CODE[TimeSlotStatus.AVAILABLE] &&
              slotStart >= startTime &&
              slotStart < endTime,
          );

          if (hasAvailable) {
            available.add(sid);
          }
        }
      }
    } catch (err: any) {
      this.logger.debug(`Batch availability tekshirish xatosi: ${err.message}`);
      // Redis xatosi — barcha stadionlarni qo'shish (DB subquery ishlaydi)
      return new Set(stadiumIds);
    }

    return available;
  }

  // ================================================================
  // LOAD & CACHE — DB dan olish va Redis Hash ga yozish
  // ================================================================

  /**
   * DB dan vaqt oynalarini olish va Redis Hash ga yozish.
   *
   * SELECT → HSET → EXPIRE
   */
  private async loadAndCacheAvailability(
    stadiumId: string,
    date: string,
  ): Promise<DayAvailability> {
    const timeSlots = await this.timeSlotRepository.find({
      where: { stadiumId, date },
      order: { startTime: 'ASC' },
      select: ['startTime', 'endTime', 'status'],
    });

    const slots: SlotAvailability[] = timeSlots.map((ts) => ({
      startTime: ts.startTime,
      endTime: ts.endTime,
      status: ts.status,
    }));

    // Redis Hash ga yozish
    await this.cacheAvailability(stadiumId, date, timeSlots);

    return {
      stadiumId,
      date,
      slots,
      fromCache: false,
    };
  }

  /**
   * Vaqt oynalarini Redis Hash ga yozish.
   *
   * HSET avail:{stadiumId}:{date} startTime1 status1 startTime2 status2 ...
   * EXPIRE avail:{stadiumId}:{date} 300
   */
  private async cacheAvailability(
    stadiumId: string,
    date: string,
    timeSlots: TimeSlot[] | SlotAvailability[],
  ): Promise<void> {
    if (!this.redis?.hSet) return;
    if (timeSlots.length === 0) return;

    const key = this.buildKey(stadiumId, date);

    try {
      // Hash data tayyorlash
      const hashData: Record<string, string> = {};
      for (const ts of timeSlots) {
        hashData[ts.startTime] = STATUS_CODE[ts.status] ?? '0';
      }

      // HSET + EXPIRE pipeline bilan
      if (this.redis.multi) {
        await this.redis
          .multi()
          .hSet(key, hashData)
          .expire(key, AVAIL_TTL_SECONDS)
          .exec();
      } else {
        await this.redis.hSet(key, hashData);
        await this.redis.expire(key, AVAIL_TTL_SECONDS);
      }
    } catch (err: any) {
      this.logger.debug(`Redis HSET xatosi (${key}): ${err.message}`);
    }
  }

  // ================================================================
  // INVALIDATION — Maqsadli kesh tozalash
  // ================================================================

  /**
   * Bitta vaqt oynasi holatini keshda yangilash.
   *
   * Booking yaratilganda, qabul/rad/bekor qilinganda chaqiriladi.
   * To'liq keshni tozalash o'rniga, faqat bitta maydonni yangilash.
   *
   * HSET avail:{stadiumId}:{date} startTime newStatusCode
   */
  async updateSlotInCache(
    stadiumId: string,
    date: string,
    startTime: string,
    newStatus: TimeSlotStatus,
  ): Promise<void> {
    if (!this.redis?.hSet) return;

    const key = this.buildKey(stadiumId, date);

    try {
      // Agar kalit mavjud bo'lsa — faqat shu maydonni yangilash
      const exists = await this.redis.exists(key);
      if (exists) {
        await this.redis.hSet(key, startTime, STATUS_CODE[newStatus]);
      }
      // Agar kesh yo'q — yangilash kerak emas (keyingi so'rovda DB dan yuklanadi)
    } catch (err: any) {
      this.logger.debug(`Redis HSET update xatosi (${key}): ${err.message}`);
    }
  }

  /**
   * Stadion+sana uchun to'liq keshni tozalash.
   *
   * Vaqt oynasi yaratilganda yoki o'chirilganda chaqiriladi.
   * (Slot soni o'zgargani uchun hash qayta qurilishi kerak)
   */
  async invalidateDay(stadiumId: string, date: string): Promise<void> {
    if (!this.redis?.del) return;

    const key = this.buildKey(stadiumId, date);

    try {
      await this.redis.del(key);
    } catch (err: any) {
      this.logger.debug(`Redis DEL xatosi (${key}): ${err.message}`);
    }
  }

  /**
   * Stadion uchun BARCHA kunlarning keshini tozalash.
   *
   * Stadion o'chirilganda yoki katta o'zgarishlarda chaqiriladi.
   * SCAN avail:{stadiumId}:* → DEL
   */
  async invalidateStadium(stadiumId: string): Promise<void> {
    if (!this.redis) return;

    const pattern = `${AVAIL_PREFIX}:${stadiumId}:*`;

    try {
      if (this.redis.scanIterator) {
        const keysToDelete: string[] = [];
        for await (const key of this.redis.scanIterator({
          MATCH: pattern,
          COUNT: 100,
        })) {
          keysToDelete.push(key);
        }
        if (keysToDelete.length > 0) {
          await this.redis.del(keysToDelete);
        }
      } else if (this.redis.keys) {
        const keys: string[] = await this.redis.keys(pattern);
        if (keys.length > 0) {
          await this.redis.del(keys);
        }
      }
    } catch (err: any) {
      this.logger.debug(`Stadion availability tozalash xatosi: ${err.message}`);
    }
  }

  // ================================================================
  // WARMUP — Bugungi va ertangi kunlar uchun keshni oldindan to'ldirish
  // ================================================================

  /**
   * Bugungi va ertangi kunlar uchun availability keshni
   * oldindan to'ldirish.
   *
   * Cron yoki OnModuleInit da chaqirilishi mumkin.
   *
   * @param stadiumIds — Faol stadionlar ro'yxati
   */
  async warmupAvailability(stadiumIds: string[]): Promise<void> {
    const today = new Date().toISOString().split('T')[0];
    const tomorrow = new Date(Date.now() + 86_400_000)
      .toISOString()
      .split('T')[0];

    let warmed = 0;

    for (const sid of stadiumIds) {
      try {
        await this.loadAndCacheAvailability(sid, today);
        await this.loadAndCacheAvailability(sid, tomorrow);
        warmed++;
      } catch {
        // Individual warmup xatosi — davom etish
      }
    }

    this.logger.log(
      `🔥 Availability warmup: ${warmed}/${stadiumIds.length} stadion ` +
        `(${today}, ${tomorrow}) keshga yuklandi`,
    );
  }

  // ================================================================
  // YORDAMCHI — Hash → SlotAvailability[]
  // ================================================================

  /**
   * Redis Hash natijasini SlotAvailability[] ga o'girish.
   *
   * Hash format: { "09:00": "0", "10:00": "2", ... }
   * → [{ startTime: "09:00", endTime: "10:00", status: AVAILABLE }, ...]
   *
   * ESLATMA: endTime Redis Hash'da saqlanmaydi (faqat startTime → status).
   * endTime ni chiqarish uchun ketma-ket slotlar orasidagi bo'shliqdan hisoblanadi.
   */
  private parseHashToSlots(hash: Record<string, string>): SlotAvailability[] {
    const entries = Object.entries(hash).sort(([a], [b]) => a.localeCompare(b));

    return entries.map(([startTime, code], idx) => {
      // endTime — keyingi slot boshlanishi yoki startTime + 1h (default)
      const nextStart = entries[idx + 1]?.[0];
      const endTime = nextStart ?? this.addOneHour(startTime);

      return {
        startTime,
        endTime,
        status: CODE_TO_STATUS[code] ?? TimeSlotStatus.AVAILABLE,
      };
    });
  }

  /**
   * Vaqtga 1 soat qo'shish (fallback endTime uchun).
   * "09:00" → "10:00"
   */
  private addOneHour(time: string): string {
    const [h, m] = time.split(':').map(Number);
    const newH = (h + 1) % 24;
    return `${String(newH).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
