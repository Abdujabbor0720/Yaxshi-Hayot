import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { RatingsService } from './ratings.service.js';
import { CreateRatingDto } from './dto/index.js';
import { Auth, CurrentUser } from '../common/decorators/index.js';
import { User } from '../users/entities/user.entity.js';

@ApiTags('Ratings - Baholar')
@ApiBearerAuth('access-token')
@Controller('stadiums/:stadiumId/ratings')
export class RatingsController {
  constructor(private readonly ratingsService: RatingsService) {}

  @Post()
  @Auth()
  @ApiOperation({
    summary: 'Stadion baholash (1-5 yulduz)',
    description: 'Stadionni 1 dan 5 gacha baholash. Qayta baholash mavjud bahoni yangilaydi.',
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({ status: 201, description: 'Baho qo\'yildi' })
  @ApiResponse({
    status: 403,
    description: 'O\'z stadionini baholay olmaysiz',
  })
  async rate(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @CurrentUser() user: User,
    @Body() createRatingDto: CreateRatingDto,
  ) {
    return this.ratingsService.rate(stadiumId, user.id, createRatingDto);
  }

  @Get()
  @ApiOperation({
    summary: 'Stadion reytingi va taqsimoti',
    description: 'O\'rtacha reyting, umumiy baholar soni va 1-5 taqsimoti',
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({ status: 200, description: 'Reyting ma\'lumotlari' })
  async getStadiumRatings(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
  ) {
    return this.ratingsService.getStadiumRatings(stadiumId);
  }

  @Get('my')
  @Auth()
  @ApiOperation({
    summary: 'Mening bahom (bu stadion uchun)',
    description: 'Joriy foydalanuvchining bu stadionga qo\'ygan bahosi',
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({ status: 200, description: 'Foydalanuvchi bahosi' })
  async getMyRating(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @CurrentUser() user: User,
  ) {
    return this.ratingsService.getUserRating(stadiumId, user.id);
  }

  @Delete()
  @Auth()
  @ApiOperation({
    summary: 'Bahoni o\'chirish',
    description: 'Bu stadion uchun qo\'yilgan bahoni o\'chirish',
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({ status: 200, description: 'Baho o\'chirildi' })
  async removeRating(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @CurrentUser() user: User,
  ) {
    return this.ratingsService.removeRating(stadiumId, user.id);
  }
}
