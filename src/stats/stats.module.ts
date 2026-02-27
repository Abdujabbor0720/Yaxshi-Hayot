/**
 * ============================================================================
 * STATS MODULE — Statistika va Admin Boshqaruvi
 * ============================================================================
 *
 * Tarkibi:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  StatsService          — Real-time agregatsiya + L1/L2 cache  │
 * │  AdminManagementService — Admin CRUD (delete yo'q)            │
 * │  StatsController       — /stats/* endpointlar                 │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Bog'liqliklar:
 * - TypeOrmModule: User, Booking, ModerationLog, Message, Stadium
 * - ChatModule: ConnectionManager (online foydalanuvchilar)
 * - MetricsModule: Prometheus metrikalar (global)
 * - CacheModule: Redis (global)
 * - ScheduleModule: @Cron 5-daqiqalik DB sync (global)
 */

import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity.js';
import { Booking } from '../bookings/entities/booking.entity.js';
import { ModerationLog } from '../moderation/entities/moderation-log.entity.js';
import { Message } from '../chat/entities/message.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { ChatModule } from '../chat/chat.module.js';
import { StatsService } from './stats.service.js';
import { AdminManagementService } from './admin-management.service.js';
import { StatsController } from './stats.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, Booking, ModerationLog, Message, Stadium]),
    forwardRef(() => ChatModule),
  ],
  controllers: [StatsController],
  providers: [StatsService, AdminManagementService],
  exports: [StatsService],
})
export class StatsModule {}
