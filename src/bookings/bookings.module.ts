import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BookingsService } from './bookings.service.js';
import { BookingsController } from './bookings.controller.js';
import { BookingCronService } from './booking-cron.service.js';
import { AvailabilityCacheService } from './availability-cache.service.js';
import { TimeSlot } from './entities/time-slot.entity.js';
import { Booking } from './entities/booking.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { StatsModule } from '../stats/stats.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([TimeSlot, Booking, Stadium]),
    StatsModule,
  ],
  controllers: [BookingsController],
  providers: [BookingsService, BookingCronService, AvailabilityCacheService],
  exports: [BookingsService, AvailabilityCacheService],
})
export class BookingsModule {}
