import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsEnum } from 'class-validator';
import { PaginationDto } from '../../common/dto/index.js';

export enum FavoriteSortBy {
  NEWEST = 'newest',
  OLDEST = 'oldest',
  PRICE_ASC = 'price_asc',
  PRICE_DESC = 'price_desc',
  RATING_DESC = 'rating_desc',
}

export class FavoriteQueryDto extends PaginationDto {
  @ApiPropertyOptional({
    enum: FavoriteSortBy,
    default: FavoriteSortBy.NEWEST,
    description: 'Saralash: newest, oldest, price_asc, price_desc, rating_desc',
  })
  @IsEnum(FavoriteSortBy)
  @IsOptional()
  sortBy?: FavoriteSortBy;
}
