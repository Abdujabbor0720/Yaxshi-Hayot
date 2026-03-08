import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { SearchService } from './search.service.js';
import { SearchDto } from './dto/index.js';

@ApiTags('Search - Qidiruv')
@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @ApiOperation({
    summary: 'Foydalanuvchi va stadionlarni qidirish',
    description:
      "type=users — username bo'yicha qidirish, type=stadiums — stadionlarni qidirish. Tur ko'rsatilmasa ikkalasi ham qidiriladi.",
  })
  @ApiResponse({
    status: 200,
    description: 'Qidiruv natijalari',
    schema: {
      example: {
        users: {
          data: [
            {
              id: 'uuid',
              firstName: 'Ali',
              lastName: 'Valiyev',
              username: 'ali_valiyev',
            },
          ],
          meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
        },
        stadiums: {
          data: [
            {
              id: 'uuid',
              name: 'Champions Arena',
              address: 'Toshkent',
              averageRating: 4.5,
            },
          ],
          meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
        },
      },
    },
  })
  async search(@Query() searchDto: SearchDto) {
    return this.searchService.search(searchDto);
  }
}
