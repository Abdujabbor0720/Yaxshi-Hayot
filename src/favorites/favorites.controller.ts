import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { FavoritesService } from './favorites.service.js';
import { FavoriteQueryDto } from './dto/index.js';
import { Auth, CurrentUser } from '../common/decorators/index.js';
import { User } from '../users/entities/user.entity.js';

@ApiTags('Favorites - Sevimlilar')
@ApiBearerAuth('access-token')
@Controller()
export class FavoritesController {
  constructor(private readonly favoritesService: FavoritesService) {}

  // ================================================================
  // TOGGLE — Sevimliga qo'shish / olib tashlash
  // ================================================================

  @Post('stadiums/:stadiumId/favorite')
  @Auth()
  @ApiOperation({
    summary: "Stadionni sevimlilarga qo'shish",
    description:
      "Stadionni foydalanuvchining sevimlilar ro'yxatiga qo'shadi. Redis Set O(1) + PostgreSQL.",
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({
    status: 201,
    description: "Stadion sevimlilarga qo'shildi",
    schema: {
      example: { added: true, savesCount: 42 },
    },
  })
  @ApiResponse({ status: 404, description: 'Stadion topilmadi' })
  @ApiResponse({ status: 409, description: 'Stadion allaqachon sevimlilarda' })
  async addFavorite(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @CurrentUser() user: User,
  ) {
    return this.favoritesService.addFavorite(user.id, stadiumId);
  }

  @Delete('stadiums/:stadiumId/favorite')
  @Auth()
  @ApiOperation({
    summary: 'Stadionni sevimlilardan olib tashlash',
    description:
      "Stadionni foydalanuvchining sevimlilar ro'yxatidan olib tashlaydi.",
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({
    status: 200,
    description: 'Stadion sevimlilardan olib tashlandi',
    schema: {
      example: { removed: true, savesCount: 41 },
    },
  })
  @ApiResponse({ status: 404, description: 'Stadion sevimlilarda topilmadi' })
  async removeFavorite(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @CurrentUser() user: User,
  ) {
    return this.favoritesService.removeFavorite(user.id, stadiumId);
  }

  @Post('stadiums/:stadiumId/favorite/toggle')
  @Auth()
  @ApiOperation({
    summary: "Stadionni sevimlilar toggle (qo'shish / olib tashlash)",
    description: "Sevimlida bo'lsa olib tashlaydi, bo'lmasa qo'shadi.",
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({
    status: 200,
    description: 'Toggle natijasi',
    schema: {
      example: { isFavorite: true, savesCount: 42 },
    },
  })
  async toggleFavorite(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @CurrentUser() user: User,
  ) {
    return this.favoritesService.toggleFavorite(user.id, stadiumId);
  }

  // ================================================================
  // CHECK — Sevimlida bormi?
  // ================================================================

  @Get('stadiums/:stadiumId/favorite')
  @Auth()
  @ApiOperation({
    summary: 'Stadion sevimlida bormi tekshirish',
    description: 'Redis SISMEMBER O(1) — juda tez. Frontend ♥ icon uchun.',
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({
    status: 200,
    description: 'Sevimli holati',
    schema: {
      example: { isFavorite: true, savesCount: 42 },
    },
  })
  async checkFavorite(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @CurrentUser() user: User,
  ) {
    const [isFavorite, savesCount] = await Promise.all([
      this.favoritesService.isFavorite(user.id, stadiumId),
      this.favoritesService.getStadiumSavesCount(stadiumId),
    ]);
    return { isFavorite, savesCount };
  }

  @Get('stadiums/:stadiumId/saves-count')
  @ApiOperation({
    summary: 'Stadionni necha kishi saqlagan',
    description:
      'Stadionning umumiy sevimlilar soni (public — auth talab qilinmaydi).',
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({
    status: 200,
    description: 'Saqlangan soni',
    schema: { example: { savesCount: 42 } },
  })
  async getStadiumSavesCount(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
  ) {
    const savesCount =
      await this.favoritesService.getStadiumSavesCount(stadiumId);
    return { savesCount };
  }

  // ================================================================
  // LIST — Foydalanuvchining sevimli stadionlari
  // ================================================================

  @Get('favorites')
  @Auth()
  @ApiOperation({
    summary: 'Mening sevimli stadionlarim',
    description:
      "Foydalanuvchining barcha sevimli stadionlari ro'yxati (sahifalangan). Saralash: newest, oldest, price_asc, price_desc, rating_desc.",
  })
  @ApiResponse({
    status: 200,
    description: "Sevimli stadionlar ro'yxati",
    schema: {
      example: {
        data: [
          {
            id: 'uuid',
            name: 'Champions Arena',
            pricePerHour: 200000,
            averageRating: 4.5,
            favoritedAt: '2025-01-15T10:00:00.000Z',
            region: { id: 1, name: 'Toshkent shahri' },
          },
        ],
        meta: {
          total: 15,
          page: 1,
          limit: 20,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      },
    },
  })
  async getUserFavorites(
    @CurrentUser() user: User,
    @Query() query: FavoriteQueryDto,
  ) {
    return this.favoritesService.getUserFavorites(user.id, query);
  }

  @Get('favorites/count')
  @Auth()
  @ApiOperation({
    summary: 'Mening sevimlilarim soni',
    description: 'Foydalanuvchining umumiy sevimli stadionlari soni.',
  })
  @ApiResponse({
    status: 200,
    description: 'Sevimlilar soni',
    schema: { example: { count: 15 } },
  })
  async getUserFavoritesCount(@CurrentUser() user: User) {
    const count = await this.favoritesService.getUserFavoritesCount(user.id);
    return { count };
  }
}
