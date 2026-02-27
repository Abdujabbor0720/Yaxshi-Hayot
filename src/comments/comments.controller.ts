import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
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
import { CommentsService } from './comments.service.js';
import { CreateCommentDto, UpdateCommentDto } from './dto/index.js';
import { Auth, CurrentUser } from '../common/decorators/index.js';
import { User } from '../users/entities/user.entity.js';

@ApiTags('Comments - Izohlar')
@ApiBearerAuth('access-token')
@Controller()
export class CommentsController {
  constructor(private readonly commentsService: CommentsService) {}

  @Post('stadiums/:stadiumId/comments')
  @Auth()
  @ApiOperation({
    summary: 'Stadion uchun izoh qoldirish',
    description: 'Autentifikatsiya qilingan foydalanuvchi stadion haqida izoh qoldiradi',
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({ status: 201, description: 'Izoh yaratildi' })
  async create(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @CurrentUser() user: User,
    @Body() createCommentDto: CreateCommentDto,
  ) {
    return this.commentsService.create(stadiumId, user.id, createCommentDto);
  }

  @Get('stadiums/:stadiumId/comments')
  @ApiOperation({
    summary: 'Stadion izohlari ro\'yxati',
    description: 'Stadion uchun yozilgan barcha izohlar (sahifalangan)',
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({ status: 200, description: 'Izohlar ro\'yxati' })
  async findByStadium(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.commentsService.findByStadium(
      stadiumId,
      page || 1,
      limit || 20,
    );
  }

  @Patch('comments/:id')
  @Auth()
  @ApiOperation({
    summary: 'Izohni tahrirlash (faqat muallif)',
    description: 'Faqat izoh muallifi o\'z izohini tahrirlashi mumkin',
  })
  @ApiParam({ name: 'id', description: 'Izoh UUID' })
  @ApiResponse({ status: 200, description: 'Izoh yangilandi' })
  @ApiResponse({ status: 403, description: 'Faqat muallif tahrirlashi mumkin' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Body() updateCommentDto: UpdateCommentDto,
  ) {
    return this.commentsService.update(id, user.id, updateCommentDto);
  }

  @Delete('comments/:id')
  @Auth()
  @ApiOperation({
    summary: 'Izohni o\'chirish (muallif yoki stadion egasi)',
    description: 'Izoh muallifi yoki stadion egasi izohni o\'chirishi mumkin',
  })
  @ApiParam({ name: 'id', description: 'Izoh UUID' })
  @ApiResponse({ status: 200, description: 'Izoh o\'chirildi' })
  @ApiResponse({
    status: 403,
    description: 'Faqat muallif yoki stadion egasi o\'chirishi mumkin',
  })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ) {
    return this.commentsService.remove(id, user.id);
  }
}
