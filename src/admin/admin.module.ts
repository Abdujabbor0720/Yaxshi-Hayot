import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminService } from './admin.service.js';
import { AdminController } from './admin.controller.js';
import { User } from '../users/entities/user.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { Booking } from '../bookings/entities/booking.entity.js';
import { Comment } from '../comments/entities/comment.entity.js';
import { StatsModule } from '../stats/stats.module.js';

/**
 * Admin moduli - foydalanuvchilar, stadionlar va izohlarni boshqarish.
 * StatsModule import — getStatistics() Redis'dan olish uchun.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([User, Stadium, Booking, Comment]),
    StatsModule,
  ],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
