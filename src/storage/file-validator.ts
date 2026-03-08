/**
 * ============================================================================
 * FILE VALIDATOR — MIME + Magic Bytes + Size tekshiruvi
 * ============================================================================
 *
 * Xavfsizlik uchun Content-Type header'ga ishonmaymiz.
 * Fayl boshidagi magic bytes (file signature) tekshiriladi.
 */

/** Ruxsat etilgan MIME turlari va ularning magic byte imzolari */
const MAGIC_SIGNATURES: Record<string, { bytes: number[]; offset: number }[]> =
  {
    'image/jpeg': [{ bytes: [0xff, 0xd8, 0xff], offset: 0 }],
    'image/png': [
      { bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], offset: 0 },
    ],
    'image/webp': [
      { bytes: [0x52, 0x49, 0x46, 0x46], offset: 0 }, // "RIFF"
    ],
    'image/heic': [
      { bytes: [0x66, 0x74, 0x79, 0x70], offset: 4 }, // "ftyp" at offset 4
    ],
    'image/heif': [{ bytes: [0x66, 0x74, 0x79, 0x70], offset: 4 }],
  };

const ALLOWED_MIMES = Object.keys(MAGIC_SIGNATURES);

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Faylni to'liq tekshirish: hajm, MIME turi, magic bytes.
 *
 * @param buffer - Fayl buffer'i (memory'da)
 * @param mimetype - Multer tomonidan aniqlangan MIME turi
 * @param maxSizeBytes - Maksimal hajm (default 5MB)
 */
export function validateImageFile(
  buffer: Buffer,
  mimetype: string,
  maxSizeBytes: number = 5 * 1024 * 1024,
): FileValidationResult {
  // 1. Hajm tekshiruvi
  if (buffer.length === 0) {
    return { valid: false, error: "Fayl bo'sh" };
  }

  if (buffer.length > maxSizeBytes) {
    const maxMb = (maxSizeBytes / (1024 * 1024)).toFixed(0);
    return {
      valid: false,
      error: `Fayl hajmi ${maxMb}MB dan oshmasligi kerak`,
    };
  }

  // 2. MIME turi tekshiruvi
  if (!ALLOWED_MIMES.includes(mimetype)) {
    return {
      valid: false,
      error: `Ruxsat etilmagan format: ${mimetype}. Faqat JPEG, PNG, WebP, HEIC`,
    };
  }

  // 3. Magic bytes tekshiruvi — fayl haqiqatan ham ko'rsatilgan formatda ekanligini tasdiqlash
  const signatures = MAGIC_SIGNATURES[mimetype];
  if (signatures) {
    const matchesSignature = signatures.some((sig) =>
      sig.bytes.every((byte, i) => buffer[sig.offset + i] === byte),
    );

    if (!matchesSignature) {
      return {
        valid: false,
        error:
          'Fayl formati kengaytmaga mos kelmaydi (magic bytes tekshiruvi muvaffaqiyatsiz)',
      };
    }
  }

  return { valid: true };
}
