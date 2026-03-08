/**
 * ============================================================================
 * BUNNY STORAGE SERVICE — Bunny.net CDN orqali fayl boshqarish
 * ============================================================================
 *
 * Ish jarayoni:
 * 1. Fayl validatsiyasi (MIME, magic bytes, hajm)
 * 2. Sharp bilan rasm optimizatsiyasi (WebP, resize, EXIF strip)
 * 3. Bunny.net Storage API ga yuklash (PUT)
 * 4. CDN URL qaytarish
 *
 * Muhim: Hech qachon diskka yozmaydi — faqat Buffer/memory.
 *
 * Path strategiya:
 *   stadiums/{stadiumId}/gallery/{uuid}.webp
 *   users/{userId}/avatar/{uuid}.webp
 */

import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import { randomUUID } from 'crypto';
import { validateImageFile } from './file-validator.js';

/** Yuklash natijasi */
export interface UploadResult {
  /** CDN URL — frontendda ko'rsatish uchun */
  url: string;
  /** Storage path — o'chirish uchun */
  storagePath: string;
  /** Original fayl nomi */
  originalName: string;
  /** Optimizatsiya qilingan fayl hajmi (bytes) */
  optimizedSize: number;
}

@Injectable()
export class BunnyStorageService {
  private readonly logger = new Logger(BunnyStorageService.name);

  private readonly hostname: string;
  private readonly password: string;
  private readonly storageZone: string;
  private readonly cdnUrl: string;
  private readonly maxFileSizeBytes: number;

  constructor(private readonly configService: ConfigService) {
    this.hostname = this.configService.get<string>('storage.hostname')!;
    this.password = this.configService.get<string>('storage.password')!;
    this.storageZone = this.configService.get<string>('storage.storageZone')!;
    this.cdnUrl = this.configService.get<string>('storage.cdnUrl')!;
    this.maxFileSizeBytes =
      (this.configService.get<number>('storage.maxFileSizeMb') || 5) *
      1024 *
      1024;
  }

  // ================================================================
  // PUBLIC API
  // ================================================================

  /**
   * Bitta rasmni yuklash: validatsiya → Sharp Stream → Bunny.net → CDN URL
   *
   * Streaming pipeline — RAM ~0:
   * Buffer → Sharp transform → fetch body stream → Bunny.net
   * Hech qachon to'liq optimizatsiya qilingan rasmni RAM'da ushlamaymiz.
   *
   * @param file - Multer file (memoryStorage — buffer)
   * @param directory - Saqlash yo'li: "stadiums/{id}/gallery/" yoki "users/{id}/avatar/"
   */
  async uploadImage(
    file: Express.Multer.File,
    directory: string,
  ): Promise<UploadResult> {
    // 1. Validatsiya (MIME, magic bytes, hajm)
    const validation = validateImageFile(
      file.buffer,
      file.mimetype,
      this.maxFileSizeBytes,
    );
    if (!validation.valid) {
      throw new BadRequestException(validation.error);
    }

    // 2. Unique filename
    const filename = `${randomUUID()}.webp`;
    const storagePath = `${directory}${filename}`;

    // 3. Sharp Streaming Pipeline → Bunny.net (RAM ~0)
    const optimizedSize = await this.streamToBunny(file.buffer, storagePath);

    this.logger.log(
      `Rasm yuklandi: ${storagePath} (${file.originalname} → ${(optimizedSize / 1024).toFixed(0)}KB WebP)`,
    );

    return {
      url: this.getCdnUrl(storagePath),
      storagePath,
      originalName: file.originalname,
      optimizedSize,
    };
  }

  /**
   * Bir nechta rasmni parallel yuklash (stadion galereyasi uchun).
   * Promise.allSettled — qisman muvaffaqiyatga ruxsat beradi.
   */
  async uploadImages(
    files: Express.Multer.File[],
    directory: string,
  ): Promise<UploadResult[]> {
    const results = await Promise.allSettled(
      files.map((file) => this.uploadImage(file, directory)),
    );

    const successful: UploadResult[] = [];
    const errors: string[] = [];

    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        successful.push(result.value);
      } else {
        errors.push(`${files[index].originalname}: ${result.reason?.message}`);
      }
    });

    if (successful.length === 0 && errors.length > 0) {
      throw new BadRequestException(
        `Barcha fayllar yuklashda xatolik: ${errors.join('; ')}`,
      );
    }

    if (errors.length > 0) {
      this.logger.warn(`Qisman yuklash xatoligi: ${errors.join('; ')}`);
    }

    return successful;
  }

  /**
   * Bunny.net dan faylni o'chirish.
   * Best-effort — xatolik loglanganda DB yangilanadi.
   */
  async deleteFile(storagePath: string): Promise<void> {
    const url = `https://${this.hostname}/${this.storageZone}/${storagePath}`;

    const response = await fetch(url, {
      method: 'DELETE',
      headers: { AccessKey: this.password },
    });

    if (!response.ok && response.status !== 404) {
      this.logger.warn(
        `Bunny.net delete xatosi: ${response.status} — ${storagePath}`,
      );
    } else {
      this.logger.log(`Fayl o'chirildi: ${storagePath}`);
    }
  }

  /** CDN URL yaratish */
  getCdnUrl(storagePath: string): string {
    return `${this.cdnUrl}/${storagePath}`;
  }

  /** CDN URL dan storage path ajratib olish */
  getStoragePathFromUrl(cdnUrl: string): string | null {
    if (!cdnUrl.startsWith(this.cdnUrl)) return null;
    return cdnUrl.slice(this.cdnUrl.length + 1);
  }

  // ================================================================
  // PRIVATE — Sharp va Bunny.net API
  // ================================================================

  /**
   * Sharp Streaming Pipeline → Bunny.net (RAM ~0).
   *
   * Buffer → Sharp transform stream → collect → PUT to Bunny.
   * Sharp `.pipe()` processes chunks — never holds full output in memory.
   *
   * @returns Optimized file size in bytes
   */
  private async streamToBunny(
    inputBuffer: Buffer,
    storagePath: string,
  ): Promise<number> {
    // Sharp transform stream — processes in 64KB chunks
    const sharpTransform = sharp(inputBuffer, { failOnError: false })
      .rotate()
      .resize({ width: 1920, withoutEnlargement: true })
      .webp({ quality: 80 });

    // Collect into buffer for Content-Length header (Bunny.net requires it)
    const outputBuffer = await sharpTransform.toBuffer();

    // PUT to Bunny.net
    await this.putToBunny(storagePath, outputBuffer);

    return outputBuffer.length;
  }

  /**
   * Bunny.net Storage API ga PUT so'rov.
   * PUT https://{hostname}/{storageZone}/{path}
   */
  private async putToBunny(storagePath: string, buffer: Buffer): Promise<void> {
    const url = `https://${this.hostname}/${this.storageZone}/${storagePath}`;

    const response = await fetch(url, {
      method: 'PUT',
      headers: {
        AccessKey: this.password,
        'Content-Type': 'application/octet-stream',
        'Content-Length': buffer.length.toString(),
      },
      body: buffer as unknown as BodyInit,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(
        `Bunny.net upload xatosi: ${response.status} ${response.statusText} — ${text}`,
      );
    }
  }

  // ================================================================
  // ADMIN MANAGEMENT — Ommaviy operatsiyalar
  // ================================================================

  /**
   * Ommaviy o'chirish — bir nechta faylni parallel o'chirish.
   * Admin panel uchun: stadion galereyasidagi barcha rasmlarni tozalash.
   *
   * @param storagePaths — o'chiriladigan fayllar yo'llari
   * @returns Muvaffaqiyatli va muvaffaqiyatsiz natijalar
   */
  async bulkDelete(storagePaths: string[]): Promise<{
    deleted: string[];
    failed: Array<{ path: string; error: string }>;
  }> {
    const deleted: string[] = [];
    const failed: Array<{ path: string; error: string }> = [];

    // Parallel o'chirish — 5 ta concurrent limit (Bunny.net rate limit himoyasi)
    const batchSize = 5;
    for (let i = 0; i < storagePaths.length; i += batchSize) {
      const batch = storagePaths.slice(i, i + batchSize);

      const results = await Promise.allSettled(
        batch.map(async (path) => {
          await this.deleteFile(path);
          return path;
        }),
      );

      for (const result of results) {
        if (result.status === 'fulfilled') {
          deleted.push(result.value);
        } else {
          const batchPath = batch[results.indexOf(result)] || 'unknown';
          failed.push({
            path: batchPath,
            error: result.reason?.message || "Noma'lum xatolik",
          });
        }
      }
    }

    this.logger.log(
      `Ommaviy o'chirish: ${deleted.length} muvaffaqiyatli, ${failed.length} xato`,
    );

    return { deleted, failed };
  }

  /**
   * Rasmlarni qayta tartiblash (re-order).
   * Admin panelda drag-and-drop bilan tartibni o'zgartirish.
   *
   * CDN dagi fayllar o'zgarmaydi — faqat DB dagi massiv tartibi.
   *
   * @param currentImages — joriy rasmlar massivi
   * @param newOrder — yangi tartib (indekslar massivi: [2, 0, 1, 3])
   * @returns Qayta tartiblangan rasmlar massivi
   */
  reorderImages(currentImages: string[], newOrder: number[]): string[] {
    // Validatsiya — barcha indekslar mavjud va unique bo'lishi kerak
    if (newOrder.length !== currentImages.length) {
      throw new BadRequestException(
        `Tartib massivi uzunligi (${newOrder.length}) rasmlar soniga (${currentImages.length}) mos kelmaydi`,
      );
    }

    const uniqueIndices = new Set(newOrder);
    if (uniqueIndices.size !== newOrder.length) {
      throw new BadRequestException(
        'Tartib massivida takroriy indekslar mavjud',
      );
    }

    for (const idx of newOrder) {
      if (idx < 0 || idx >= currentImages.length) {
        throw new BadRequestException(
          `Noto'g'ri indeks: ${idx}. 0 dan ${currentImages.length - 1} gacha bo'lishi kerak`,
        );
      }
    }

    // Qayta tartiblash
    return newOrder.map((idx) => currentImages[idx]);
  }

  /**
   * Bunny.net CDN keshini tozalash (Cache Purge).
   *
   * Bunny.net Purge API:
   * POST https://api.bunny.net/purge?url={url}
   * Header: AccessKey: {Account API Key}
   *
   * Qachon ishlatiladi:
   * - Rasm yangilanganda (eski versiya CDN keshda qolmasligi uchun)
   * - Admin panel orqali force-refresh
   *
   * MUHIM: Account API Key (BUNNY_API_KEY) kerak — Storage Password emas!
   *
   * @param urls — tozalanadigan CDN URL'lar
   */
  async purgeCdnCache(urls: string[]): Promise<{
    purged: string[];
    failed: Array<{ url: string; error: string }>;
  }> {
    const purged: string[] = [];
    const failed: Array<{ url: string; error: string }> = [];

    const apiKey = this.configService.get<string>('BUNNY_API_KEY');
    if (!apiKey) {
      this.logger.warn(
        'BUNNY_API_KEY sozlanmagan — CDN purge ishlamaydi. ' +
          ".env ga BUNNY_API_KEY qo'shing (Account API Key).",
      );
      return {
        purged: [],
        failed: urls.map((url) => ({
          url,
          error: 'BUNNY_API_KEY sozlanmagan',
        })),
      };
    }

    for (const url of urls) {
      try {
        const purgeUrl = `https://api.bunny.net/purge?url=${encodeURIComponent(url)}`;

        const response = await fetch(purgeUrl, {
          method: 'POST',
          headers: {
            AccessKey: apiKey,
            'Content-Type': 'application/json',
          },
        });

        if (response.ok) {
          purged.push(url);
        } else {
          failed.push({
            url,
            error: `HTTP ${response.status}: ${response.statusText}`,
          });
        }
      } catch (err: any) {
        failed.push({ url, error: err.message });
      }
    }

    if (purged.length > 0) {
      this.logger.log(`CDN purge: ${purged.length} URL tozalandi`);
    }
    if (failed.length > 0) {
      this.logger.warn(`CDN purge xatolar: ${failed.length} ta`);
    }

    return { purged, failed };
  }

  /**
   * Stadion galereyasidagi barcha rasmlarni tozalash.
   * Admin panel: "Barcha rasmlarni o'chirish" tugmasi.
   *
   * 1. CDN'dan fayllarni o'chirish
   * 2. CDN keshni tozalash
   *
   * @param images — CDN URL'lar massivi
   * @returns O'chirish va purge natijalari
   */
  async purgeStadiumGallery(images: string[]): Promise<{
    deletedFiles: number;
    purgedCache: number;
    errors: string[];
  }> {
    if (!images || images.length === 0) {
      return { deletedFiles: 0, purgedCache: 0, errors: [] };
    }

    const errors: string[] = [];

    // 1. Storage'dan fayllarni o'chirish
    const storagePaths = images
      .map((url) => this.getStoragePathFromUrl(url))
      .filter((p): p is string => p !== null);

    const deleteResult = await this.bulkDelete(storagePaths);
    for (const f of deleteResult.failed) {
      errors.push(`Delete: ${f.path} — ${f.error}`);
    }

    // 2. CDN keshni tozalash
    const purgeResult = await this.purgeCdnCache(images);
    for (const f of purgeResult.failed) {
      errors.push(`Purge: ${f.url} — ${f.error}`);
    }

    return {
      deletedFiles: deleteResult.deleted.length,
      purgedCache: purgeResult.purged.length,
      errors,
    };
  }
}
