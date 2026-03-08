/**
 * ============================================================================
 * STORAGE CONTROLLER — Fayl yuklash va o'chirish endpointlari
 * ============================================================================
 *
 * Endpointlar:
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │  POST   /stadiums/:id/images           — Stadion rasmlarini yuklash     │
 * │  DELETE /stadiums/:id/images/:index     — Stadion rasmini o'chirish     │
 * │  PATCH  /users/me/avatar               — Avatar yuklash/yangilash      │
 * │  DELETE /users/me/avatar               — Avatarni o'chirish            │
 * └──────────────────────────────────────────────────────────────────────────┘
 *
 * Barcha endpointlar @VerifiedAuth() bilan himoyalangan.
 * Multer MemoryStorage — diskka hech narsa yozilmaydi.
 */

import {
  Controller,
  Post,
  Delete,
  Patch,
  Param,
  ParseUUIDPipe,
  ParseIntPipe,
  UploadedFiles,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { FilesInterceptor, FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiConsumes,
  ApiBody,
  ApiParam,
} from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { VerifiedAuth, CurrentUser } from '../common/decorators/index.js';
import { User } from '../users/entities/user.entity.js';
import { BunnyStorageService } from './storage.service.js';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Stadium } from '../stadiums/entities/stadium.entity.js';

/** Multer sozlamalari — faqat memory, max 5MB */
const MULTER_OPTIONS = {
  storage: memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
};

/** Stadion uchun maksimal rasm soni */
const MAX_STADIUM_IMAGES = 20;

@ApiTags('Storage - Fayl yuklash')
@Controller()
export class StorageController {
  private readonly logger = new Logger(StorageController.name);

  constructor(
    private readonly storageService: BunnyStorageService,
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  // ================================================================
  // STADIUM IMAGES
  // ================================================================

  @Post('stadiums/:id/images')
  @VerifiedAuth()
  @UseInterceptors(FilesInterceptor('images', 10, MULTER_OPTIONS))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Stadion rasmlarini yuklash (max 10 ta)',
    description:
      'Multipart/form-data orqali rasmlar yuklash. ' +
      'Rasmlar avtomatik WebP formatga konvertatsiya qilinadi, ' +
      'max 1920px kenglikka resize qilinadi va EXIF metadata tozalanadi. ' +
      'Bunny.net CDN orqali tezkor yetkaziladi.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        images: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
          description:
            'Rasmlar (JPEG, PNG, WebP, HEIC). Max 10 ta, har biri max 5MB.',
        },
      },
    },
  })
  @ApiParam({ name: 'id', description: 'Stadion UUID' })
  @ApiResponse({
    status: 201,
    description: 'Rasmlar muvaffaqiyatli yuklandi',
    schema: {
      example: {
        message: '3 ta rasm muvaffaqiyatli yuklandi',
        uploaded: [
          {
            url: 'https://yaxshihayot-cdn.b-cdn.net/stadiums/uuid/gallery/uuid.webp',
            originalName: 'photo.jpg',
          },
        ],
        totalImages: 5,
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Validatsiya xatosi (format, hajm, limit)',
  })
  @ApiResponse({ status: 403, description: 'Bu stadion sizga tegishli emas' })
  @ApiResponse({ status: 404, description: 'Stadion topilmadi' })
  async uploadStadiumImages(
    @Param('id', ParseUUIDPipe) stadiumId: string,
    @UploadedFiles() files: Express.Multer.File[],
    @CurrentUser() user: User,
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestException('Kamida 1 ta rasm yuklang');
    }

    // Stadion tekshiruvi va ownership
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId },
      select: ['id', 'ownerId', 'images'],
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    if (stadium.ownerId !== user.id) {
      throw new ForbiddenException('Bu stadion sizga tegishli emas');
    }

    // Rasm limiti tekshiruvi (mavjud + yangi <= 20)
    const existingCount = stadium.images?.length || 0;
    if (existingCount + files.length > MAX_STADIUM_IMAGES) {
      throw new BadRequestException(
        `Maksimal ${MAX_STADIUM_IMAGES} ta rasm. ` +
          `Hozirda ${existingCount} ta mavjud, yana ${MAX_STADIUM_IMAGES - existingCount} ta qo'shish mumkin`,
      );
    }

    // Yuklash (validate → Sharp → Bunny.net)
    const directory = `stadiums/${stadiumId}/gallery/`;
    const results = await this.storageService.uploadImages(files, directory);
    const newUrls = results.map((r) => r.url);

    // Atomic: faqat muvaffaqiyatli yuklashdan keyin DB yangilash
    const updatedImages = [...(stadium.images || []), ...newUrls];
    await this.stadiumRepository.update(stadiumId, { images: updatedImages });

    return {
      message: `${results.length} ta rasm muvaffaqiyatli yuklandi`,
      uploaded: results.map((r) => ({
        url: r.url,
        originalName: r.originalName,
        optimizedSize: r.optimizedSize,
      })),
      totalImages: updatedImages.length,
    };
  }

  @Delete('stadiums/:id/images/:imageIndex')
  @VerifiedAuth()
  @ApiOperation({
    summary: "Stadion rasmini o'chirish (index bo'yicha)",
    description:
      "Berilgan indeksdagi rasmni Bunny.net CDN dan va bazadan o'chiradi.",
  })
  @ApiParam({ name: 'id', description: 'Stadion UUID' })
  @ApiParam({
    name: 'imageIndex',
    type: Number,
    description: 'Rasm indeksi (0 dan boshlab)',
  })
  @ApiResponse({ status: 200, description: "Rasm muvaffaqiyatli o'chirildi" })
  @ApiResponse({ status: 400, description: "Noto'g'ri rasm indeksi" })
  @ApiResponse({ status: 403, description: 'Bu stadion sizga tegishli emas' })
  @ApiResponse({ status: 404, description: 'Stadion topilmadi' })
  async deleteStadiumImage(
    @Param('id', ParseUUIDPipe) stadiumId: string,
    @Param('imageIndex', ParseIntPipe) imageIndex: number,
    @CurrentUser() user: User,
  ) {
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId },
      select: ['id', 'ownerId', 'images'],
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    if (stadium.ownerId !== user.id) {
      throw new ForbiddenException('Bu stadion sizga tegishli emas');
    }

    const images = stadium.images || [];
    if (imageIndex < 0 || imageIndex >= images.length) {
      throw new BadRequestException(
        `Noto'g'ri rasm indeksi. Mavjud indekslar: 0—${images.length - 1}`,
      );
    }

    const imageUrl = images[imageIndex];

    // CDN dan o'chirish (best-effort — xatolik DB operatsiyasini to'xtatmaydi)
    const storagePath = this.storageService.getStoragePathFromUrl(imageUrl);
    if (storagePath) {
      await this.storageService.deleteFile(storagePath).catch((err) => {
        this.logger.warn(`CDN fayl o'chirishda xatolik: ${err.message}`);
      });
    }

    // DB dan olib tashlash
    const updatedImages = images.filter((_, i) => i !== imageIndex);
    await this.stadiumRepository.update(stadiumId, { images: updatedImages });

    return {
      message: "Rasm muvaffaqiyatli o'chirildi",
      totalImages: updatedImages.length,
    };
  }

  // ================================================================
  // USER AVATAR
  // ================================================================

  @Patch('users/me/avatar')
  @VerifiedAuth()
  @UseInterceptors(FileInterceptor('avatar', MULTER_OPTIONS))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Foydalanuvchi avatarini yuklash/yangilash',
    description:
      'Avatar rasmini yuklash. Avtomatik WebP konvertatsiya, ' +
      "max 512px resize. Eski avatar Bunny.net dan o'chiriladi.",
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        avatar: {
          type: 'string',
          format: 'binary',
          description: 'Avatar rasm (JPEG, PNG, WebP, HEIC). Max 5MB.',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Avatar muvaffaqiyatli yangilandi',
    schema: {
      example: {
        message: 'Avatar muvaffaqiyatli yangilandi',
        avatarUrl:
          'https://yaxshihayot-cdn.b-cdn.net/users/uuid/avatar/uuid.webp',
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validatsiya xatosi' })
  async uploadAvatar(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: User,
  ) {
    if (!file) {
      throw new BadRequestException('Avatar fayli yuklang');
    }

    // Eski avatarni Bunny.net dan o'chirish (agar mavjud va CDN URL bo'lsa)
    if (user.avatarUrl) {
      const oldPath = this.storageService.getStoragePathFromUrl(user.avatarUrl);
      if (oldPath) {
        await this.storageService.deleteFile(oldPath).catch((err) => {
          this.logger.warn(`Eski avatar o'chirishda xatolik: ${err.message}`);
        });
      }
    }

    // Yangi avatar yuklash
    const directory = `users/${user.id}/avatar/`;
    const result = await this.storageService.uploadImage(file, directory);

    // DB yangilash
    await this.userRepository.update(user.id, { avatarUrl: result.url });

    return {
      message: 'Avatar muvaffaqiyatli yangilandi',
      avatarUrl: result.url,
    };
  }

  @Delete('users/me/avatar')
  @VerifiedAuth()
  @ApiOperation({
    summary: "Avatarni o'chirish",
    description:
      "Foydalanuvchi avatarini Bunny.net CDN dan va bazadan o'chiradi.",
  })
  @ApiResponse({ status: 200, description: "Avatar o'chirildi" })
  async deleteAvatar(@CurrentUser() user: User) {
    if (user.avatarUrl) {
      const storagePath = this.storageService.getStoragePathFromUrl(
        user.avatarUrl,
      );
      if (storagePath) {
        await this.storageService.deleteFile(storagePath).catch((err) => {
          this.logger.warn(`Avatar o'chirishda xatolik: ${err.message}`);
        });
      }
    }

    await this.userRepository.update(user.id, { avatarUrl: null });

    return { message: "Avatar muvaffaqiyatli o'chirildi" };
  }
}
