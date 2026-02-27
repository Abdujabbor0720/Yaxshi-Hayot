import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FavoritesService } from './favorites.service.js';
import { FavoritesController } from './favorites.controller.js';
import { Favorite } from './entities/favorite.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Favorite, Stadium])],
  controllers: [FavoritesController],
  providers: [FavoritesService],
  exports: [FavoritesService],
})
export class FavoritesModule {}
