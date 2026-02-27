import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RatingsService } from './ratings.service.js';
import { RatingsController } from './ratings.controller.js';
import { Rating } from './entities/rating.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Rating, Stadium]),
    // CacheModule isGlobal: true — app.module.ts da global qilib sozlangan
  ],
  controllers: [RatingsController],
  providers: [RatingsService],
  exports: [RatingsService],
})
export class RatingsModule {}
