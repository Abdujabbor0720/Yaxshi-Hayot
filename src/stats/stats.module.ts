/**
 * ============================================================================
 * STATS MODULE — Statistika va Admin Boshqaruvi (Chat-free)
 * ============================================================================
 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity.js';
import { Booking } from '../bookings/entities/booking.entity.js';
import { ModerationLog } from '../moderation/entities/moderation-log.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { StatsService } from './stats.service.js';
import { AdminManagementService } from './admin-management.service.js';
import { StatsController } from './stats.controller.js';

@Module({
  imports: [TypeOrmModule.forFeature([User, Booking, ModerationLog, Stadium])],
  controllers: [StatsController],
  providers: [StatsService, AdminManagementService],
  exports: [StatsService],
})
export class StatsModule {}
