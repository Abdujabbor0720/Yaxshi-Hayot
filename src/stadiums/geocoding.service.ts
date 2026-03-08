/**
 * ============================================================================
 * GEOCODING SERVICE — Reverse Geocoding (Koordinata → Manzil)
 * ============================================================================
 *
 * Maqsad:
 * - Foydalanuvchi xaritadan nuqta tanlaganda → manzil avtomatik to'ldirish
 * - Stadion yaratishda lat/lng → region/district avtomatik aniqlash
 * - Nominatim (OpenStreetMap) API — bepul, rate limit: 1 req/sec
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  Client → POST /stadiums { lat, lng }                          │
 * │       ↓                                                        │
 * │  GeocodingService.reverseGeocode(lat, lng)                     │
 * │       ↓                                                        │
 * │  Redis Cache → agar mavjud bo'lsa, keshdan qaytarish           │
 * │       ↓ (cache miss)                                           │
 * │  Nominatim API → https://nominatim.openstreetmap.org/reverse   │
 * │       ↓                                                        │
 * │  { address, region, district, city } qaytarish                 │
 * │       ↓                                                        │
 * │  Redis ga yozish (TTL: 7 kun — manzillar kam o'zgaradi)       │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * MUHIM: Nominatim rate limit — 1 req/sec.
 * Production'da Google Geocoding API yoki Yandex Geocoder ishlating.
 * ============================================================================
 */

import { Injectable, Logger, Inject } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { ConfigService } from '@nestjs/config';

export interface GeocodingResult {
  /** To'liq manzil matni */
  displayName: string;
  /** Viloyat/shahar nomi */
  region: string | null;
  /** Tuman nomi */
  district: string | null;
  /** Shahar nomi */
  city: string | null;
  /** Mahalla/ko'cha */
  street: string | null;
  /** ISO 3166-1 mamlakat kodi */
  countryCode: string | null;
}

@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);

  /** Nominatim rate limit — oxirgi so'rov vaqti */
  private lastRequestTime = 0;

  /** Kesh TTL — 7 kun (manzillar kam o'zgaradi) */
  private readonly CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  /** Nominatim minimal interval — 1100ms (1 req/sec + buffer) */
  private readonly MIN_INTERVAL_MS = 1100;

  constructor(
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Reverse Geocoding — koordinatalardan manzil aniqlash.
   *
   * 1. Redis keshni tekshirish (7 kun TTL)
   * 2. Nominatim API ga so'rov yuborish
   * 3. Natijani keshga yozish
   *
   * @param lat Kenglik (latitude)
   * @param lng Uzunlik (longitude)
   * @returns GeocodingResult yoki null (xatolik bo'lsa)
   */
  async reverseGeocode(
    lat: number,
    lng: number,
  ): Promise<GeocodingResult | null> {
    // Koordinatalarni yaxlitlash (6 kasr — ~0.1m aniqlik)
    const roundedLat = Math.round(lat * 1_000_000) / 1_000_000;
    const roundedLng = Math.round(lng * 1_000_000) / 1_000_000;

    // ================================================================
    // 1. KESH TEKSHIRISH
    // ================================================================
    const cacheKey = `geocode:reverse:${roundedLat}:${roundedLng}`;

    try {
      const cached = await this.cacheManager.get<GeocodingResult>(cacheKey);
      if (cached) {
        return cached;
      }
    } catch {
      // Kesh xatosi — davom etamiz
    }

    // ================================================================
    // 2. RATE LIMIT — Nominatim 1 req/sec
    // ================================================================
    await this.enforceRateLimit();

    // ================================================================
    // 3. NOMINATIM API
    // ================================================================
    try {
      const userAgent =
        this.configService.get<string>('app.name') || 'YaxshiHayot/1.0';
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${roundedLat}&lon=${roundedLng}&zoom=16&addressdetails=1&accept-language=uz,ru,en`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);

      const response = await fetch(url, {
        headers: {
          'User-Agent': userAgent,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!response.ok) {
        this.logger.warn(
          `Nominatim API xatosi: ${response.status} ${response.statusText}`,
        );
        return null;
      }

      const data = await response.json();

      const result: GeocodingResult = {
        displayName: data.display_name || '',
        region: data.address?.state || data.address?.province || null,
        district:
          data.address?.county ||
          data.address?.suburb ||
          data.address?.city_district ||
          null,
        city:
          data.address?.city ||
          data.address?.town ||
          data.address?.village ||
          null,
        street: data.address?.road || data.address?.street || null,
        countryCode: data.address?.country_code || null,
      };

      // ================================================================
      // 4. KESHGA YOZISH (7 kun TTL)
      // ================================================================
      try {
        await this.cacheManager.set(cacheKey, result, this.CACHE_TTL_MS);
      } catch {
        // Kesh yozish xatosi — natija qaytarish
      }

      return result;
    } catch (error: any) {
      if (error.name === 'AbortError') {
        this.logger.warn('Nominatim API timeout (5s)');
      } else {
        this.logger.error(`Geocoding xatosi: ${error.message}`);
      }
      return null;
    }
  }

  /**
   * Forward Geocoding — manzildan koordinata aniqlash.
   * (Qo'shimcha — kerak bo'lganda ishlatiladi)
   *
   * @param query Qidiruv matni (manzil)
   * @returns { lat, lng } yoki null
   */
  async forwardGeocode(
    query: string,
  ): Promise<{ lat: number; lng: number } | null> {
    const cacheKey = `geocode:forward:${query.toLowerCase().trim()}`;

    try {
      const cached = await this.cacheManager.get<{ lat: number; lng: number }>(
        cacheKey,
      );
      if (cached) return cached;
    } catch {}

    await this.enforceRateLimit();

    try {
      const userAgent =
        this.configService.get<string>('app.name') || 'YaxshiHayot/1.0';
      const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1&countrycodes=uz&accept-language=uz,ru,en`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);

      const response = await fetch(url, {
        headers: {
          'User-Agent': userAgent,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!response.ok) return null;

      const data = (await response.json()) as any[];
      if (!data?.length) return null;

      const result = {
        lat: parseFloat(data[0].lat),
        lng: parseFloat(data[0].lon),
      };

      try {
        await this.cacheManager.set(cacheKey, result, this.CACHE_TTL_MS);
      } catch {}

      return result;
    } catch {
      return null;
    }
  }

  /**
   * Rate limit — Nominatim 1 req/sec.
   * So'rovlar orasida kamida 1100ms kutish.
   */
  private async enforceRateLimit(): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.lastRequestTime;

    if (elapsed < this.MIN_INTERVAL_MS) {
      const waitTime = this.MIN_INTERVAL_MS - elapsed;
      await new Promise((resolve) => setTimeout(resolve, waitTime));
    }

    this.lastRequestTime = Date.now();
  }
}
