import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { InvoicesController } from './invoices.controller.js';
import { InvoicesService } from './invoices.service.js';
import { Invoice } from './entities/invoice.entity.js';
import { Booking } from '../bookings/entities/booking.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { TelegramModule } from '../telegram/telegram.module.js';
import { TG_NOTIFICATIONS_QUEUE } from '../telegram/constants.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Invoice, Booking, Stadium]),
    BullModule.registerQueue({
      name: TG_NOTIFICATIONS_QUEUE,
      defaultJobOptions: {
        removeOnComplete: { age: 86_400, count: 10_000 },
        removeOnFail: { age: 7 * 86_400 },
      },
    }),
    forwardRef(() => TelegramModule),
  ],
  controllers: [InvoicesController],
  providers: [InvoicesService],
  exports: [InvoicesService],
})
export class InvoicesModule {}
