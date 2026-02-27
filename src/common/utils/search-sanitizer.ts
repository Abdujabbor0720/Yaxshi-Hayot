/**
 * ===============================================================
 * QIDIRUV SO'ROVINI SANITIZATSIYA VA VALIDATSIYA
 * ===============================================================
 *
 * Himoya turlari:
 *   ✅ SQL Injection — maxsus belgilarni tozalash
 *   ✅ ReDoS (Regular Expression Denial of Service) — regex bombalarini bloklash
 *   ✅ XSS — HTML/script teglarni olib tashlash
 *   ✅ Unicode normalizatsiya — tutash belgilarni standartlashtirish
 *   ✅ Uzunlik cheklash — DoS hujumlarini oldini olish
 */

/** Sanitizatsiyalangan qidiruv natijasi */
export interface SanitizedQuery {
  /** Tozalangan qidiruv so'zi */
  query: string;
  /** Asl so'rov o'zgartirilganmi */
  wasSanitized: boolean;
  /** PostgreSQL FTS uchun tsquery formati */
  tsQuery: string;
}

/** Xavfli belgilar — SQL injection uchun */
const SQL_INJECTION_PATTERN = /['";\\`\-\-\/\*]/g;

/** ReDoS xavfli pattern'lar — takrorlanuvchi guruhlash */
const REDOS_PATTERNS = [
  /(.+)+$/,     // Kataklik backtracking
  /(\w+)+$/,
  /(a+)+$/,
  /(\s+)+$/,
];

/** HTML/Script teglar */
const HTML_TAGS_PATTERN = /<[^>]*>/g;

/** Ruxsat etilgan belgilar — faqat harflar, raqamlar, bo'shliq va asosiy tinish belgilari */
const ALLOWED_CHARS_PATTERN = /[^\p{L}\p{N}\s\-_.,']/gu;

/** Ketma-ket bo'shliqlar */
const MULTIPLE_SPACES = /\s{2,}/g;

/** Maksimal qidiruv so'zi uzunligi */
const MAX_QUERY_LENGTH = 200;

/** Minimal qidiruv so'zi uzunligi */
const MIN_QUERY_LENGTH = 1;

/**
 * Qidiruv so'rovini tozalash va xavfsiz qilish.
 *
 * @param rawQuery — Foydalanuvchidan kelgan xom so'rov
 * @returns SanitizedQuery — Tozalangan so'rov + FTS formati
 *
 * @example
 * sanitizeSearchQuery("  Champions' Arena; DROP TABLE --  ")
 * // → { query: "Champions Arena DROP TABLE", tsQuery: "Champions:* & Arena:* & DROP:* & TABLE:*", wasSanitized: true }
 */
export function sanitizeSearchQuery(rawQuery: string): SanitizedQuery {
  let wasSanitized = false;
  let query = rawQuery;

  // 1. Null/undefined himoya
  if (!query || typeof query !== 'string') {
    return { query: '', tsQuery: '', wasSanitized: false };
  }

  // 2. Unicode normalizatsiya (NFC formati)
  query = query.normalize('NFC');

  // 3. HTML teglarni olib tashlash
  const afterHtml = query.replace(HTML_TAGS_PATTERN, '');
  if (afterHtml !== query) wasSanitized = true;
  query = afterHtml;

  // 4. SQL injection belgilarini olib tashlash
  const afterSql = query.replace(SQL_INJECTION_PATTERN, '');
  if (afterSql !== query) wasSanitized = true;
  query = afterSql;

  // 5. Ruxsat etilmagan belgilarni olib tashlash
  const afterChars = query.replace(ALLOWED_CHARS_PATTERN, '');
  if (afterChars !== query) wasSanitized = true;
  query = afterChars;

  // 6. Ketma-ket bo'shliqlarni bitta bo'shliqqa kamaytirish
  query = query.replace(MULTIPLE_SPACES, ' ').trim();

  // 7. Uzunlikni cheklash
  if (query.length > MAX_QUERY_LENGTH) {
    query = query.substring(0, MAX_QUERY_LENGTH);
    wasSanitized = true;
  }

  // 8. Bo'sh yoki juda qisqa so'rov
  if (query.length < MIN_QUERY_LENGTH) {
    return { query: '', tsQuery: '', wasSanitized };
  }

  // 9. ReDoS tekshiruvi — pattern bombalarini aniqlash
  if (isReDosSuspicious(query)) {
    // Xavfli pattern aniqlandi — faqat alfanumerik belgilarni qoldirish
    query = query.replace(/[^\p{L}\p{N}\s]/gu, '').trim();
    wasSanitized = true;
  }

  // 10. PostgreSQL FTS uchun tsquery formatiga o'girish
  const tsQuery = buildTsQuery(query);

  return { query, tsQuery, wasSanitized };
}

/**
 * ReDoS xavfli pattern'larni aniqlash.
 * Takrorlanuvchi belgilar ketma-ketligi bo'lsa, xavfli deb belgilaydi.
 */
function isReDosSuspicious(input: string): boolean {
  // Juda ko'p takrorlanuvchi belgilar
  if (/(.)\1{20,}/.test(input)) return true;

  // Juda ko'p maxsus belgilar (regex operatorlari)
  const specialChars = (input.match(/[.*+?^${}()|[\]\\]/g) || []).length;
  if (specialChars > input.length * 0.3) return true;

  return false;
}

/**
 * Tozalangan so'rovni PostgreSQL tsquery formatiga o'girish.
 * Har bir so'z prefix qidiruv (:*) bilan birlashtiriladi.
 *
 * @example
 * buildTsQuery("Champions Arena")
 * // → "Champions:* & Arena:*"
 *
 * buildTsQuery("futbol maydon")
 * // → "futbol:* & maydon:*"
 */
function buildTsQuery(query: string): string {
  const words = query
    .split(/\s+/)
    .filter((w) => w.length >= 1)
    .map((word) => {
      // Maxsus tsquery belgilarini tozalash
      const clean = word.replace(/[&|!:*()'"<>]/g, '');
      return clean.length > 0 ? `${clean}:*` : null;
    })
    .filter(Boolean);

  return words.join(' & ');
}

/**
 * Qidiruv so'zi validatsiyasi — asosiy tekshiruvlar.
 */
export function validateSearchQuery(query: string): {
  isValid: boolean;
  error?: string;
} {
  if (!query || typeof query !== 'string') {
    return { isValid: false, error: 'Qidiruv so\'rovi bo\'sh bo\'lmasligi kerak' };
  }

  if (query.trim().length < MIN_QUERY_LENGTH) {
    return {
      isValid: false,
      error: `Qidiruv so'rovi kamida ${MIN_QUERY_LENGTH} ta belgidan iborat bo'lishi kerak`,
    };
  }

  if (query.length > MAX_QUERY_LENGTH * 2) {
    return {
      isValid: false,
      error: `Qidiruv so'rovi ${MAX_QUERY_LENGTH} ta belgidan oshmasligi kerak`,
    };
  }

  return { isValid: true };
}
