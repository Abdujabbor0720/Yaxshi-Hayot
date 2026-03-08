/**
 * ============================================================================
 * I18N MIDDLEWARE — Til Aniqlash va Request ga Biriktirish
 * ============================================================================
 *
 * Til aniqlash tartibi (birinchi topilgan ishlatiladi):
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. X-Language header (frontend explicit yuboradi)              │
 * │  2. Accept-Language header (brauzer/Telegram)                   │
 * │  3. Telegram language_code (initData'dan keladi)                │
 * │  4. Default: 'uz'                                               │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Request ga `req.lang` property qo'shiladi.
 * Response headerga `Content-Language` qo'yiladi.
 */

import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import {
  SUPPORTED_LANGUAGES,
  DEFAULT_LANGUAGE,
  type SupportedLang,
} from './i18n.service.js';

/**
 * Express Request kengaytmasi — tiplar uchun.
 */
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Aniqlangan til kodi */
      lang: SupportedLang;
    }
  }
}

@Injectable()
export class I18nMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const lang = this.detectLanguage(req);
    req.lang = lang;
    res.setHeader('Content-Language', lang);
    next();
  }

  /**
   * Tilni aniqlash — prioritet tartibi.
   */
  private detectLanguage(req: Request): SupportedLang {
    // 1. X-Language header — frontend explicit
    const xLang = req.headers['x-language'];
    if (xLang) {
      const resolved = this.resolve(String(xLang));
      if (resolved) return resolved;
    }

    // 2. Accept-Language header
    const acceptLang = req.headers['accept-language'];
    if (acceptLang) {
      const resolved = this.parseAcceptLanguage(String(acceptLang));
      if (resolved) return resolved;
    }

    // 3. Query param (deep link, Telegram WebApp start_param holatlari)
    const queryLang = req.query?.lang;
    if (queryLang) {
      const resolved = this.resolve(String(queryLang));
      if (resolved) return resolved;
    }

    // 4. Default
    return DEFAULT_LANGUAGE;
  }

  /**
   * Accept-Language sarlavhasini parse qilish.
   *
   * Misol: "ru-RU,ru;q=0.9,en-US;q=0.8,uz;q=0.7"
   * Natija: birinchi qo'llab-quvvatlanadigan til.
   */
  private parseAcceptLanguage(header: string): SupportedLang | null {
    // Tillarni quality bo'yicha tartiblash
    const languages = header
      .split(',')
      .map((part) => {
        const [langTag, qPart] = part.trim().split(';');
        const quality = qPart
          ? parseFloat(qPart.replace('q=', '').trim()) || 0
          : 1;
        return { lang: langTag.trim(), quality };
      })
      .sort((a, b) => b.quality - a.quality);

    // Birinchi mos kelgan tilni olish
    for (const { lang } of languages) {
      const resolved = this.resolve(lang);
      if (resolved) return resolved;
    }

    return null;
  }

  /**
   * Til kodini resolve — "ru-RU" → "ru", "en-US" → "en", "uz-Latn" → "uz"
   */
  private resolve(langCode: string): SupportedLang | null {
    const normalized = langCode.toLowerCase().slice(0, 2) as SupportedLang;
    return SUPPORTED_LANGUAGES.includes(normalized) ? normalized : null;
  }
}
