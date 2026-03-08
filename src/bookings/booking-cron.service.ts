/**
 * ============================================================================
 * BOOKING CRON SERVICE — Avtomatik Holat Boshqaruvi
 * ============================================================================
 *
 * NestJS @Cron() dekoratori yordamida avtomatik ishlaydigan vazifalar:
 *
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  CRON VAZIFALARI:                                              │
 * │                                                                │
 * │  1. expirePendingBookings() — Har 5 daqiqada                  │
 * │     PENDING bronlar 24 soat ichida tasdiqlanmasa → EXPIRED     │
 * │     TimeSlot: HOLD → AVAILABLE (qayta band qilish mumkin)      │
 * │                                                                │
 * │  2. completeFinishedBookings() — Har 10 daqiqada               │
 * │     ACCEPTED bronlar — vaqt oynasi (date+endTime) o'tgan bo'lsa│
 * │     → COMPLETED                                                │
 * │     TimeSlot: BOOKED → AVAILABLE (keyingi kunlar uchun)        │
 * │                                                                │
 * │  Nega Cron?                                                    │
 * │  - 200K CCU da real-time tekshirish qimmat                     │
 * │  - Batch UPDATE 1000x samarali                                 │
 * │  - PostgreSQL tranzaksiya bilan atomik                         │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In, LessThan } from 'typeorm';
import { Booking, BookingStatus } from './entities/booking.entity.js';
import { TimeSlotStatus } from './entities/time-slot.entity.js';
import { AvailabilityCacheService } from './availability-cache.service.js';
import { MultiLevelCacheService } from '../common/cache/multi-level-cache.service.js';

@Injectable()
export class BookingCronService {
  private readonly logger = new Logger(BookingCronService.name);

  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepository: Repository<Booking>,
    private readonly dataSource: DataSource,
    private readonly availabilityCache: AvailabilityCacheService,
    private readonly multiLevelCache: MultiLevelCacheService,
  ) {}

  // ================================================================
  // 1. MUDDATI O'TGAN PENDING BRONLARNI EXPIRED QILISH
  // ================================================================

  /**
   * Har 5 daqiqada: 24 soat ichida tasdiqlanmagan PENDING bronlarni
   * EXPIRED holatiga o'tkazish va TimeSlot'ni bo'shatish.
   *
   * Nima uchun 5 daqiqa?
   * - Real-time bo'lishi shart emas (foydalanuvchi 24h kutgan, 5 min farq qilmaydi)
   * - DB yuklamasini kamaytiradi
   * - 200K CCU da har soniya query yuborish ratsional emas
   */
  @Cron(CronExpression.EVERY_5_MINUTES, {
    name: 'expire-pending-bookings',
  })
  async expirePendingBookings(): Promise<void> {
    const now = new Date();

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Muddati o'tgan PENDING bronlarni topish
      const expiredBookings = await queryRunner.manager.find(Booking, {
        where: {
          status: BookingStatus.PENDING,
          expiresAt: LessThan(now),
        },
        relations: ['timeSlot'],
        select: {
          id: true,
          timeSlotId: true,
          stadiumId: true,
          userId: true,
          timeSlot: { id: true, date: true, startTime: true, stadiumId: true },
        },
      });

      if (expiredBookings.length === 0) {
        await queryRunner.commitTransaction();
        return;
      }

      const bookingIds = expiredBookings.map((b) => b.id);
      const timeSlotIds = expiredBookings.map((b) => b.timeSlotId);

      // Batch UPDATE: PENDING → EXPIRED
      await queryRunner.manager
        .createQueryBuilder()
        .update(Booking)
        .set({ status: BookingStatus.EXPIRED })
        .where({ id: In(bookingIds) })
        .execute();

      // TimeSlot'larni bo'shatish: HOLD → AVAILABLE
      // @VersionColumn uchun version ni ham oshirish kerak
      // (createQueryBuilder.update() @VersionColumn ni avtomatik oshirmaydi)
      if (timeSlotIds.length > 0) {
        await queryRunner.query(
          `UPDATE time_slots
           SET status = 'available', version = version + 1
           WHERE id = ANY($1)`,
          [timeSlotIds],
        );
      }

      await queryRunner.commitTransaction();

      // Availability keshni tozalash — slotlar AVAILABLE ga qaytdi
      const invalidatedStadiums = new Set<string>();
      for (const booking of expiredBookings) {
        if (booking.timeSlot) {
          this.availabilityCache
            .updateSlotInCache(
              booking.timeSlot.stadiumId,
              booking.timeSlot.date,
              booking.timeSlot.startTime,
              TimeSlotStatus.AVAILABLE,
            )
            .catch(() => {});
          invalidatedStadiums.add(booking.timeSlot.stadiumId);
        }
      }
      for (const sid of invalidatedStadiums) {
        this.multiLevelCache
          .invalidateByPrefix(`bookings:timeslots:${sid}:`)
          .catch(() => {});
      }

      this.logger.log(
        `⏰ ${expiredBookings.length} ta muddati o'tgan bron EXPIRED qilindi`,
      );
    } catch (error: any) {
      await queryRunner.rollbackTransaction();
      this.logger.error(`❌ PENDING → EXPIRED xatolik: ${error.message}`);
    } finally {
      await queryRunner.release();
    }
  }

  // ================================================================
  // 2. YAKUNLANGAN ACCEPTED BRONLARNI COMPLETED QILISH
  // ================================================================

  /**
   * Har 10 daqiqada: vaqt oynasi (date + endTime) o'tgan ACCEPTED bronlarni
   * COMPLETED holatiga o'tkazish va TimeSlot'ni bo'shatish.
   *
   * SQL:
   * WHERE status = 'accepted'
   * AND (date || ' ' || endTime)::timestamptz < NOW()
   */
  @Cron(CronExpression.EVERY_10_MINUTES, {
    name: 'complete-finished-bookings',
  })
  async completeFinishedBookings(): Promise<void> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      /**
       * ACCEPTED bronlar uchun:
       * TimeSlot'ning date + endTime vaqti hozirgi vaqtdan o'tgan bo'lsa
       * → COMPLETED.
       *
       * Raw SQL: date va time ustunlarini birlashtirib timestamptz ga aylantirish
       * PostgreSQL'da samarali ishlaydi.
       */
      const finishedBookings: Array<{
        booking_id: string;
        timeSlotId: string;
        stadiumId: string;
        slot_date: string;
        slot_start: string;
      }> = await queryRunner.query(`
          SELECT b.id AS booking_id, b."timeSlotId", b."stadiumId",
                 ts.date AS slot_date, ts."startTime" AS slot_start
          FROM bookings b
          INNER JOIN time_slots ts ON ts.id = b."timeSlotId"
          WHERE b.status = 'accepted'
            AND (ts.date + ts."endTime") < NOW()
        `);

      if (finishedBookings.length === 0) {
        await queryRunner.commitTransaction();
        return;
      }

      const bookingIds = finishedBookings.map((b) => b.booking_id);
      const timeSlotIds = finishedBookings.map((b) => b.timeSlotId);

      // Batch UPDATE: ACCEPTED → COMPLETED
      await queryRunner.manager
        .createQueryBuilder()
        .update(Booking)
        .set({ status: BookingStatus.COMPLETED })
        .where({ id: In(bookingIds) })
        .execute();

      // TimeSlot'larni bo'shatish: BOOKED → AVAILABLE
      // @VersionColumn uchun version ni ham oshirish kerak
      if (timeSlotIds.length > 0) {
        await queryRunner.query(
          `UPDATE time_slots
           SET status = 'available', version = version + 1
           WHERE id = ANY($1)`,
          [timeSlotIds],
        );
      }

      await queryRunner.commitTransaction();

      // Availability keshni tozalash — slotlar AVAILABLE ga qaytdi
      const invalidatedStadiums2 = new Set<string>();
      for (const fb of finishedBookings) {
        if (fb.stadiumId && fb.slot_date && fb.slot_start) {
          this.availabilityCache
            .updateSlotInCache(
              fb.stadiumId,
              fb.slot_date,
              fb.slot_start,
              TimeSlotStatus.AVAILABLE,
            )
            .catch(() => {});
          invalidatedStadiums2.add(fb.stadiumId);
        }
      }
      for (const sid of invalidatedStadiums2) {
        this.multiLevelCache
          .invalidateByPrefix(`bookings:timeslots:${sid}:`)
          .catch(() => {});
      }

      this.logger.log(
        `✅ ${finishedBookings.length} ta yakunlangan bron COMPLETED qilindi`,
      );
    } catch (error: any) {
      await queryRunner.rollbackTransaction();
      this.logger.error(`❌ ACCEPTED → COMPLETED xatolik: ${error.message}`);
    } finally {
      await queryRunner.release();
    }
  }
}
