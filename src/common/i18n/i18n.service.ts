/**
 * ============================================================================
 * I18N SERVICE — Tarjima Xizmati (LRU Keshli)
 * ============================================================================
 *
 * Strategiya:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. Startup da barcha til fayllarini RAM ga yuklash             │
 * │  2. LRU Cache — har bir "lang:key" juftligi uchun              │
 * │  3. Hech qanday so'rovda filesystem o'qilmaydi                 │
 * │  4. Interpolation: "Salom, {name}!" → "Salom, Ali!"            │
 * │  5. Fallback: en → uz → key qaytarish                          │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Qo'llanilishi:
 *   i18nService.t('booking.created', 'uz')
 *   i18nService.t('common.not_found', 'ru', { entity: 'Stadion' })
 */

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { LRUCache } from 'lru-cache';

/** Qo'llab-quvvatlanadigan tillar */
export type SupportedLang = 'uz' | 'ru' | 'en';

/** Mavjud tillar ro'yxati */
export const SUPPORTED_LANGUAGES: SupportedLang[] = ['uz', 'ru', 'en'];

/** Default til */
export const DEFAULT_LANGUAGE: SupportedLang = 'uz';

/** Tarjima lug'ati turi — nested JSON */
type TranslationDict = Record<string, Record<string, string>>;

@Injectable()
export class I18nService implements OnModuleInit {
  private readonly logger = new Logger(I18nService.name);

  /**
   * RAM dagi lug'atlar: { uz: {...}, ru: {...}, en: {...} }
   * Startup da bir marta yuklanadi — keyin o'zgarmaydi.
   */
  private readonly dictionaries = new Map<SupportedLang, TranslationDict>();

  /**
   * LRU Cache — "uz:booking.created" → "Bron yaratildi"
   * Max 5000 ta entry — barcha til+key kombinatsiyalari sig'adi.
   * TTL yo'q — lug'atlar runtime da o'zgarmaydi.
   */
  private readonly cache = new LRUCache<string, string>({
    max: 5_000,
  });

  /**
   * Module init — barcha til fayllarini RAM ga yuklash.
   * Faqat BIR MARTA chaqiriladi.
   */
  async onModuleInit(): Promise<void> {
    await this.loadDictionaries();
    this.logger.log(
      `🌐 I18n yuklandi: ${this.dictionaries.size} ta til, ` +
        `${this.getTotalKeys()} ta kalit`,
    );
  }

  /**
   * Til fayllarini yuklash — import() orqali (filesystem access faqat startup da).
   */
  private async loadDictionaries(): Promise<void> {
    const loaders: Array<{ lang: SupportedLang; load: () => Promise<any> }> = [
      {
        lang: 'uz',
        load: () => import('./locales/uz.json', { with: { type: 'json' } }),
      },
      {
        lang: 'ru',
        load: () => import('./locales/ru.json', { with: { type: 'json' } }),
      },
      {
        lang: 'en',
        load: () => import('./locales/en.json', { with: { type: 'json' } }),
      },
    ];

    for (const { lang, load } of loaders) {
      try {
        const module = await load();
        this.dictionaries.set(lang, module.default || module);
      } catch (err) {
        this.logger.error(`❌ ${lang}.json yuklab bo'lmadi: ${err}`);
        this.dictionaries.set(lang, {});
      }
    }
  }

  /**
   * Tarjima olish.
   *
   * @param key — dot-notation kalit: "booking.created", "common.not_found"
   * @param lang — til kodi: 'uz' | 'ru' | 'en'
   * @param params — interpolation parametrlari: { name: 'Ali' }
   * @returns Tarjima qilingan string
   *
   * @example
   *   t('booking.created', 'uz') → "Bron yaratildi"
   *   t('common.error', 'ru')    → "Произошла ошибка"
   */
  t(
    key: string,
    lang?: SupportedLang | string,
    params?: Record<string, string | number>,
  ): string {
    const resolvedLang = this.resolveLang(lang);
    const cacheKey = `${resolvedLang}:${key}`;

    // 1. LRU cache dan
    const cached = this.cache.get(cacheKey);
    if (cached !== undefined) {
      return params ? this.interpolate(cached, params) : cached;
    }

    // 2. Lug'atdan izlash
    const value = this.lookup(key, resolvedLang);

    // 3. Cache ga saqlash
    this.cache.set(cacheKey, value);

    return params ? this.interpolate(value, params) : value;
  }

  /**
   * Lug'atdan qidirish — fallback chain: lang → en → key
   */
  private lookup(key: string, lang: SupportedLang): string {
    const [section, messageKey] = key.split('.', 2);
    if (!section || !messageKey) return key;

    // Asosiy til
    const dict = this.dictionaries.get(lang);
    if (dict?.[section]?.[messageKey]) {
      return dict[section][messageKey];
    }

    // Fallback: English
    if (lang !== 'en') {
      const enDict = this.dictionaries.get('en');
      if (enDict?.[section]?.[messageKey]) {
        return enDict[section][messageKey];
      }
    }

    // Fallback: Uzbek (default)
    if (lang !== 'uz') {
      const uzDict = this.dictionaries.get('uz');
      if (uzDict?.[section]?.[messageKey]) {
        return uzDict[section][messageKey];
      }
    }

    // Key qaytarish (tarjima topilmadi)
    return key;
  }

  /**
   * Interpolation — {placeholder} larni qiymat bilan almashtirish.
   *
   * @example
   *   interpolate("Salom, {name}!", { name: "Ali" }) → "Salom, Ali!"
   */
  private interpolate(
    template: string,
    params: Record<string, string | number>,
  ): string {
    return template.replace(/\{(\w+)\}/g, (_, paramKey: string) => {
      return params[paramKey] !== undefined
        ? String(params[paramKey])
        : `{${paramKey}}`;
    });
  }

  /**
   * Til kodini resolve qilish — noma'lum til kelsa default ga tushish.
   */
  private resolveLang(lang?: string): SupportedLang {
    if (!lang) return DEFAULT_LANGUAGE;
    const normalized = lang.toLowerCase().slice(0, 2) as SupportedLang;
    return SUPPORTED_LANGUAGES.includes(normalized)
      ? normalized
      : DEFAULT_LANGUAGE;
  }

  /**
   * Barcha kalitlar soni — diagnostika uchun.
   */
  private getTotalKeys(): number {
    let total = 0;
    for (const dict of this.dictionaries.values()) {
      for (const section of Object.values(dict)) {
        total += Object.keys(section).length;
      }
    }
    return total;
  }

  /**
   * Mavjud tillar ro'yxatini olish — app-config uchun.
   */
  getAvailableLanguages(): Array<{ code: SupportedLang; name: string }> {
    return [
      { code: 'uz', name: "O'zbekcha" },
      { code: 'ru', name: 'Русский' },
      { code: 'en', name: 'English' },
    ];
  }

  /**
   * Biror til uchun barcha tarjimalarni olish — frontend uchun bulk load.
   */
  getDictionary(lang?: string): TranslationDict {
    const resolvedLang = this.resolveLang(lang);
    return this.dictionaries.get(resolvedLang) || {};
  }
}
