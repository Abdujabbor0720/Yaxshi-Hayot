/**
 * ============================================================================
 * BOOKINGS SERVICE — Race Condition-Proof Bron Tizimi
 * ============================================================================
 *
 * 200K CCU (Concurrent Users) uchun optimallashtirilgan:
 *
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  RACE CONDITION HIMOYASI — IKKI QATLAMLI                       │
 * │                                                                │
 * │  200K foydalanuvchi bir vaqtda bitta vaqt oynasini             │
 * │  band qilmoqchi → faqat 1 tasi muvaffaqiyatli:                │
 * │                                                                │
 * │  Qatlam 1: SELECT ... FOR UPDATE (Pessimistic Write Lock)      │
 * │  ┌───────────────────────────────────────────────────────────┐ │
 * │  │  PostgreSQL qator darajasida qulf qo'yadi.               │ │
 * │  │  Birinchi tranzaksiya qulfni oladi → yozadi → bo'shatadi │ │
 * │  │  Qolgan 199,999 tranzaksiya kutadi yoki xatolik oladi.  │ │
 * │  └───────────────────────────────────────────────────────────┘ │
 * │                                                                │
 * │  Qatlam 2: @VersionColumn (Optimistic Lock)                    │
 * │  ┌───────────────────────────────────────────────────────────┐ │
 * │  │  TimeSlot'da version ustuni. Har bir save() +1 oshadi.   │ │
 * │  │  Agar ikki tranzaksiya bir vaqtda version=X o'qigan bo'lsa│ │
 * │  │  → birinchisi version=X+1 qiladi                        │ │
 * │  │  → ikkinchisi WHERE version=X shartiga mos kelmaydi      │ │
 * │  │  → OptimisticLockVersionMismatchError!                   │ │
 * │  └───────────────────────────────────────────────────────────┘ │
 * │                                                                │
 * │  Natija: Duplikat bron MUTLAQO MUMKIN EMAS.                   │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Status Flow:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  Foydalanuvchi: createBooking → PENDING (TimeSlot → HOLD)      │
 * │  Egasi/Admin:   accept → ACCEPTED (TimeSlot → BOOKED)          │
 * │  Egasi/Admin:   reject → REJECTED (TimeSlot → AVAILABLE)       │
 * │  Foydalanuvchi:  cancel → CANCELLED (TimeSlot → AVAILABLE)     │
 * │  Cron (24h):    expire → EXPIRED (TimeSlot → AVAILABLE)        │
 * │  Cron (endTime): complete → COMPLETED (TimeSlot → AVAILABLE)   │
 * └─────────────────────────────────────────────────────────────────┘
 */

import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { TimeSlot, TimeSlotStatus } from './entities/time-slot.entity.js';
import { Booking, BookingStatus } from './entities/booking.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import {
  CreateTimeSlotsDto,
  CreateBookingDto,
  TimeSlotQueryDto,
} from './dto/index.js';
import { PaginatedResult } from '../common/dto/index.js';
import { StatsService } from '../stats/stats.service.js';
import { AvailabilityCacheService } from './availability-cache.service.js';
import { MultiLevelCacheService } from '../common/cache/multi-level-cache.service.js';

/** Bron yaratilgandan keyin tasdiqlanishi kerak bo'lgan vaqt (soat) */
const BOOKING_EXPIRY_HOURS = 24;

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    @InjectRepository(TimeSlot)
    private readonly timeSlotRepository: Repository<TimeSlot>,
    @InjectRepository(Booking)
    private readonly bookingRepository: Repository<Booking>,
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    private readonly dataSource: DataSource,
    private readonly statsService: StatsService,
    private readonly availabilityCache: AvailabilityCacheService,
    private readonly multiLevelCache: MultiLevelCacheService,
  ) {}

  // ================================================================
  // VAQT OYNALARI BOSHQARUVI (Stadion Egasi)
  // ================================================================

  /**
   * Stadion uchun vaqt oynalari yaratish (faqat egasi)
   */
  async createTimeSlots(
    stadiumId: string,
    userId: string,
    createTimeSlotsDto: CreateTimeSlotsDto,
  ) {
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId, isActive: true },
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    if (stadium.ownerId !== userId) {
      throw new ForbiddenException(
        'Faqat stadion egasi vaqt oynalarini boshqara oladi',
      );
    }

    // Sana o'tgan emasligini tekshirish
    const slotDate = new Date(createTimeSlotsDto.date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (slotDate < today) {
      throw new BadRequestException(
        "O'tgan sana uchun vaqt oynasi yaratib bo'lmaydi",
      );
    }

    // Vaqt oralig'ini tekshirish
    for (const slot of createTimeSlotsDto.slots) {
      if (slot.startTime >= slot.endTime) {
        throw new BadRequestException(
          `Boshlanish vaqti (${slot.startTime}) tugash vaqtidan (${slot.endTime}) oldin bo'lishi kerak`,
        );
      }
    }

    // Ustma-ust tushadigan vaqt oynalarini tekshirish
    const existingSlots = await this.timeSlotRepository.find({
      where: { stadiumId, date: createTimeSlotsDto.date },
    });

    const newSlots: TimeSlot[] = [];

    for (const slotDto of createTimeSlotsDto.slots) {
      // Check overlap with existing
      const hasOverlap = existingSlots.some(
        (existing) =>
          slotDto.startTime < existing.endTime &&
          slotDto.endTime > existing.startTime,
      );

      if (hasOverlap) {
        throw new ConflictException(
          `Vaqt oynasi ${slotDto.startTime}-${slotDto.endTime} mavjud vaqt oynasi bilan ustma-ust tushadi`,
        );
      }

      // Yangi oynalar o'zaro ustma-ust tushishini tekshirish
      const hasInternalOverlap = newSlots.some(
        (ns) =>
          slotDto.startTime < ns.endTime && slotDto.endTime > ns.startTime,
      );

      if (hasInternalOverlap) {
        throw new ConflictException(
          `Vaqt oynasi ${slotDto.startTime}-${slotDto.endTime} boshqa yangi oyna bilan ustma-ust tushadi`,
        );
      }

      const timeSlot = this.timeSlotRepository.create({
        date: createTimeSlotsDto.date,
        startTime: slotDto.startTime,
        endTime: slotDto.endTime,
        stadiumId,
        status: TimeSlotStatus.AVAILABLE,
      });

      newSlots.push(timeSlot);
    }

    const saved = await this.timeSlotRepository.save(newSlots);

    // Availability keshni tozalash — yangi slotlar qo'shildi
    this.availabilityCache
      .invalidateDay(stadiumId, createTimeSlotsDto.date)
      .catch(() => {});

    return saved;
  }

  /**
   * Stadion vaqt oynalarini olish.
   * MultiLevelCache: L1=10s, L2=60s (tez-tez so'raladigan endpoint)
   */
  async getTimeSlots(
    stadiumId: string,
    query: TimeSlotQueryDto,
  ): Promise<PaginatedResult<TimeSlot>> {
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId, isActive: true },
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    // Kesh kaliti
    const cacheKey = `bookings:timeslots:${stadiumId}:${JSON.stringify(query)}`;

    return this.multiLevelCache.getOrSet<PaginatedResult<TimeSlot>>(
      cacheKey,
      async () => {
        const qb = this.timeSlotRepository
          .createQueryBuilder('slot')
          .where('slot.stadiumId = :stadiumId', { stadiumId })
          .leftJoinAndSelect('slot.booking', 'booking');

        if (query.date) {
          qb.andWhere('slot.date = :date', { date: query.date });
        } else {
          // Odatda bugungi va kelgusi kunlarni ko'rsatish
          const today = new Date().toISOString().split('T')[0];
          qb.andWhere('slot.date >= :today', { today });
        }

        if (query.status) {
          qb.andWhere('slot.status = :status', { status: query.status });
        }

        const page = query.page ?? 1;
        const limit = query.limit ?? 20;
        const skip = (page - 1) * limit;

        qb.orderBy('slot.date', 'ASC').addOrderBy('slot.startTime', 'ASC');

        const [data, total] = await qb.take(limit).skip(skip).getManyAndCount();

        return new PaginatedResult(data, total, page, limit);
      },
      { l1TtlMs: 10_000, l2TtlMs: 60_000 },
    );
  }

  // ================================================================
  // BRON YARATISH — RACE CONDITION HIMOYASI
  // ================================================================

  /**
   * Vaqt oynasini bron qilish.
   *
   * 200K CCU Race Condition Himoyasi:
   *
   * ```
   * Client A (sana: 15.03, 09:00-10:00)     Client B (sana: 15.03, 09:00-10:00)
   *    │                                        │
   *    ▼                                        ▼
   * BEGIN TRANSACTION                      BEGIN TRANSACTION
   *    │                                        │
   *    ▼                                        ▼
   * SELECT ... FOR UPDATE                  SELECT ... FOR UPDATE
   * (TimeSlot qulflanadi ✅)              (KUTADI... ⏳ — A tugagunicha)
   *    │                                        │
   *    ▼                                        │
   * status=AVAILABLE → HOLD                     │
   * Booking(PENDING) yaratiladi                 │
   * COMMIT ✅                                    │
   *    │                                        ▼
   *    │                              (Qulf bo'shadi, B o'qiydi)
   *    │                              status=HOLD → ConflictException ❌
   *    │                              ROLLBACK
   *    ▼                                        ▼
   * PENDING bron yaratildi ✅        "Bu vaqt oynasi allaqachon band" ❌
   * ```
   */
  async createBooking(userId: string, createBookingDto: CreateBookingDto) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('SERIALIZABLE');

    try {
      // ================================================================
      // 1-QATLAM: SELECT FOR UPDATE — Pessimistic Write Lock
      // ================================================================
      const timeSlot = await queryRunner.manager.findOne(TimeSlot, {
        where: { id: createBookingDto.timeSlotId },
        lock: { mode: 'pessimistic_write' },
        relations: ['stadium'],
      });

      if (!timeSlot) {
        throw new NotFoundException('Vaqt oynasi topilmadi');
      }

      // Faqat AVAILABLE holatdagi slotni band qilish mumkin
      if (timeSlot.status !== TimeSlotStatus.AVAILABLE) {
        throw new ConflictException(
          'Bu vaqt oynasi allaqachon band (boshqa foydalanuvchi tomonidan)',
        );
      }

      // O'tgan vaqt emasligini tekshirish
      const slotDate = new Date(timeSlot.date);
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      if (slotDate < today) {
        throw new BadRequestException(
          "O'tgan vaqt oynalarini bron qilib bo'lmaydi",
        );
      }

      // O'z stadionini band qilishga ruxsat yo'q
      if (timeSlot.stadium.ownerId === userId) {
        throw new BadRequestException("O'z stadioningizni band qila olmaysiz");
      }

      // Bu foydalanuvchining bu stadion uchun PENDING broni bormi?
      const existingPending = await queryRunner.manager.findOne(Booking, {
        where: {
          userId,
          stadiumId: timeSlot.stadiumId,
          status: BookingStatus.PENDING,
        },
      });

      if (existingPending) {
        throw new ConflictException(
          'Bu stadion uchun allaqachon PENDING broningiz bor. ' +
            'Avval u tasdiqlansin yoki bekor qiling.',
        );
      }

      // ================================================================
      // 2-QATLAM: Optimistic Lock — @VersionColumn orqali
      // ================================================================
      // TimeSlot'ni HOLD holatiga o'tkazish
      // save() chaqirilganda version avtomatik tekshiriladi.
      // Agar boshqa tranzaksiya allaqachon o'zgartirgan bo'lsa →
      // OptimisticLockVersionMismatchError tashlanadi.
      timeSlot.status = TimeSlotStatus.HOLD;
      await queryRunner.manager.save(timeSlot);

      // 24 soatlik muddat
      const expiresAt = new Date();
      expiresAt.setHours(expiresAt.getHours() + BOOKING_EXPIRY_HOURS);

      // Bron yaratish (PENDING)
      const booking = queryRunner.manager.create(Booking, {
        userId,
        timeSlotId: timeSlot.id,
        stadiumId: timeSlot.stadiumId,
        note: createBookingDto.note || null,
        status: BookingStatus.PENDING,
        expiresAt,
      } as Partial<Booking>);

      const savedBooking = await queryRunner.manager.save(booking);

      await queryRunner.commitTransaction();

      // Redis INCR — yangi booking hisoblagichi
      this.statsService.incrTodayBookings().catch(() => {});

      // Availability kesh yangilash — slot HOLD ga o'tdi
      this.availabilityCache
        .updateSlotInCache(
          timeSlot.stadiumId,
          timeSlot.date,
          timeSlot.startTime,
          TimeSlotStatus.HOLD,
        )
        .catch(() => {});

      // TimeSlot list keshni tozalash
      this.multiLevelCache
        .invalidateByPrefix(`bookings:timeslots:${timeSlot.stadiumId}:`)
        .catch(() => {});

      this.logger.log(
        `📅 Yangi bron: booking=${savedBooking.id.slice(0, 8)}... ` +
          `user=${userId.slice(0, 8)}... slot=${timeSlot.id.slice(0, 8)}... ` +
          `status=PENDING (24h muddat)`,
      );

      return {
        booking: savedBooking,
        message:
          'Bron qilindi! Stadion egasi 24 soat ichida tasdiqlashi kerak.',
        expiresAt,
      };
    } catch (error: any) {
      await queryRunner.rollbackTransaction();

      // Optimistic Lock xatoligini aniq xabar bilan qaytarish
      if (error.name === 'OptimisticLockVersionMismatchError') {
        throw new ConflictException(
          'Bu vaqt oynasi boshqa foydalanuvchi tomonidan band qilindi. ' +
            'Iltimos, boshqa vaqt tanlang.',
        );
      }

      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  // ================================================================
  // STADION EGASI / ADMIN: ACCEPT — Bronni Tasdiqlash
  // ================================================================

  /**
   * Bronni tasdiqlash — faqat stadion egasi yoki admin.
   *
   * Flow:
   * 1. Booking: PENDING → ACCEPTED
   * 2. TimeSlot: HOLD → BOOKED
   */
  async acceptBooking(
    bookingId: string,
    deciderId: string,
    isAdmin: boolean,
    reason?: string,
  ): Promise<Booking> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('SERIALIZABLE');

    try {
      // Bookingni qulflash — cron bilan race condition oldini olish
      const booking = await queryRunner.manager.findOne(Booking, {
        where: { id: bookingId },
        relations: ['timeSlot', 'timeSlot.stadium', 'user'],
        lock: { mode: 'pessimistic_write' },
      });

      if (!booking) {
        throw new NotFoundException('Bron topilmadi');
      }

      if (booking.status !== BookingStatus.PENDING) {
        throw new BadRequestException(
          `Faqat PENDING bronni tasdiqlash mumkin. Hozirgi holat: ${booking.status}`,
        );
      }

      // Ruxsat tekshiruvi: stadion egasi yoki admin
      if (!isAdmin && booking.timeSlot?.stadium?.ownerId !== deciderId) {
        throw new ForbiddenException(
          'Faqat stadion egasi yoki admin bronni tasdiqlashi mumkin',
        );
      }

      // Muddati o'tgan emasligini tekshirish
      if (booking.expiresAt < new Date()) {
        throw new BadRequestException(
          "Bron muddati o'tgan. Foydalanuvchi qayta bron qilishi kerak.",
        );
      }

      // TimeSlot hali HOLD ekanligini tekshirish (cron o'zgartirmagan bo'lishi kerak)
      if (booking.timeSlot && booking.timeSlot.status !== TimeSlotStatus.HOLD) {
        throw new ConflictException(
          `TimeSlot holati kutilmagan: ${booking.timeSlot.status}. ` +
            "Bron muddati o'tgan yoki tizim xatosi.",
        );
      }

      // Booking: PENDING → ACCEPTED
      booking.status = BookingStatus.ACCEPTED;
      booking.decidedBy = deciderId;
      booking.decidedAt = new Date();
      booking.decisionReason = reason || null;
      await queryRunner.manager.save(booking);

      // TimeSlot: HOLD → BOOKED
      if (booking.timeSlot) {
        booking.timeSlot.status = TimeSlotStatus.BOOKED;
        await queryRunner.manager.save(booking.timeSlot);
      }

      await queryRunner.commitTransaction();

      // Redis INCR — booking accepted hisoblagichi
      this.statsService.onBookingAccepted().catch(() => {});

      // Availability kesh yangilash — slot BOOKED ga o'tdi
      if (booking.timeSlot) {
        this.availabilityCache
          .updateSlotInCache(
            booking.stadiumId,
            booking.timeSlot.date,
            booking.timeSlot.startTime,
            TimeSlotStatus.BOOKED,
          )
          .catch(() => {});

        this.multiLevelCache
          .invalidateByPrefix(`bookings:timeslots:${booking.stadiumId}:`)
          .catch(() => {});
      }

      this.logger.log(
        `✅ ACCEPTED: booking=${bookingId.slice(0, 8)}... ` +
          `by=${deciderId.slice(0, 8)}... ${isAdmin ? '(admin)' : '(owner)'}`,
      );

      return booking;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  // ================================================================
  // STADION EGASI / ADMIN: REJECT — Bronni Rad Etish
  // ================================================================

  /**
   * Bronni rad etish — faqat stadion egasi yoki admin.
   *
   * Flow:
   * 1. Booking: PENDING → REJECTED
   * 2. TimeSlot: HOLD → AVAILABLE (qayta band qilish mumkin)
   */
  async rejectBooking(
    bookingId: string,
    deciderId: string,
    isAdmin: boolean,
    reason: string,
  ): Promise<Booking> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('SERIALIZABLE');

    try {
      const booking = await queryRunner.manager.findOne(Booking, {
        where: { id: bookingId },
        relations: ['timeSlot', 'timeSlot.stadium', 'user'],
        lock: { mode: 'pessimistic_write' },
      });

      if (!booking) {
        throw new NotFoundException('Bron topilmadi');
      }

      if (booking.status !== BookingStatus.PENDING) {
        throw new BadRequestException(
          `Faqat PENDING bronni rad etish mumkin. Hozirgi holat: ${booking.status}`,
        );
      }

      // Ruxsat tekshiruvi
      if (!isAdmin && booking.timeSlot?.stadium?.ownerId !== deciderId) {
        throw new ForbiddenException(
          'Faqat stadion egasi yoki admin bronni rad etishi mumkin',
        );
      }

      // Booking: PENDING → REJECTED
      booking.status = BookingStatus.REJECTED;
      booking.decidedBy = deciderId;
      booking.decidedAt = new Date();
      booking.decisionReason = reason;
      await queryRunner.manager.save(booking);

      // TimeSlot: HOLD → AVAILABLE (qayta band qilish mumkin)
      if (booking.timeSlot) {
        booking.timeSlot.status = TimeSlotStatus.AVAILABLE;
        await queryRunner.manager.save(booking.timeSlot);
      }

      await queryRunner.commitTransaction();

      // Redis INCR — booking rejected hisoblagichi
      this.statsService.onBookingRejected().catch(() => {});

      // Availability kesh yangilash — slot AVAILABLE ga qaytdi
      if (booking.timeSlot) {
        this.availabilityCache
          .updateSlotInCache(
            booking.stadiumId,
            booking.timeSlot.date,
            booking.timeSlot.startTime,
            TimeSlotStatus.AVAILABLE,
          )
          .catch(() => {});

        this.multiLevelCache
          .invalidateByPrefix(`bookings:timeslots:${booking.stadiumId}:`)
          .catch(() => {});
      }

      this.logger.log(
        `❌ REJECTED: booking=${bookingId.slice(0, 8)}... ` +
          `by=${deciderId.slice(0, 8)}... reason="${reason.slice(0, 50)}"`,
      );

      return booking;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  // ================================================================
  // FOYDALANUVCHI / EGASI: CANCEL — Bronni Bekor Qilish
  // ================================================================

  /**
   * Bronni bekor qilish.
   *
   * Kim bekor qilishi mumkin:
   * - Bron egasi (foydalanuvchi)
   * - Stadion egasi
   * - Admin
   *
   * Qaysi holatda bekor qilish mumkin:
   * - PENDING → CANCELLED (hali tasdiqlanmagan)
   * - ACCEPTED → CANCELLED (tasdiqlangan, lekin bekor qilindi)
   */
  async cancelBooking(bookingId: string, userId: string, isAdmin = false) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('SERIALIZABLE');

    try {
      const booking = await queryRunner.manager.findOne(Booking, {
        where: { id: bookingId },
        relations: ['timeSlot', 'timeSlot.stadium'],
        lock: { mode: 'pessimistic_write' },
      });

      if (!booking) {
        throw new NotFoundException('Bron topilmadi');
      }

      const isBookingOwner = booking.userId === userId;
      const isStadiumOwner = booking.timeSlot?.stadium?.ownerId === userId;

      if (!isBookingOwner && !isStadiumOwner && !isAdmin) {
        throw new ForbiddenException(
          'Faqat bron egasi, stadion egasi yoki admin bronni bekor qilishi mumkin',
        );
      }

      // Faqat PENDING yoki ACCEPTED bronni bekor qilish mumkin
      if (
        booking.status !== BookingStatus.PENDING &&
        booking.status !== BookingStatus.ACCEPTED
      ) {
        throw new BadRequestException(
          `Bu bronni bekor qilib bo'lmaydi. Hozirgi holat: ${booking.status}`,
        );
      }

      // Asl holatni saqlash (Redis DECR uchun)
      const wasPending = booking.status === BookingStatus.PENDING;

      // Booking: PENDING/ACCEPTED → CANCELLED
      booking.status = BookingStatus.CANCELLED;
      booking.decidedBy = userId;
      booking.decidedAt = new Date();
      await queryRunner.manager.save(booking);

      // TimeSlot: HOLD/BOOKED → AVAILABLE
      if (booking.timeSlot) {
        booking.timeSlot.status = TimeSlotStatus.AVAILABLE;
        await queryRunner.manager.save(booking.timeSlot);
      }

      await queryRunner.commitTransaction();

      // Redis counter yangilash — faqat PENDING dan bekor qilingan bo'lsa
      // ACCEPTED bronlar allaqachon onBookingAccepted() orqali pending'dan chiqarilgan
      if (wasPending) {
        this.statsService.onBookingCancelled().catch(() => {});
      }

      // Availability kesh yangilash — slot AVAILABLE ga qaytdi
      if (booking.timeSlot) {
        this.availabilityCache
          .updateSlotInCache(
            booking.stadiumId,
            booking.timeSlot.date,
            booking.timeSlot.startTime,
            TimeSlotStatus.AVAILABLE,
          )
          .catch(() => {});

        this.multiLevelCache
          .invalidateByPrefix(`bookings:timeslots:${booking.stadiumId}:`)
          .catch(() => {});
      }

      this.logger.log(
        `🚫 CANCELLED: booking=${bookingId.slice(0, 8)}... ` +
          `by=${userId.slice(0, 8)}...`,
      );

      return { message: 'Bron muvaffaqiyatli bekor qilindi' };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  // ================================================================
  // FOYDALANUVCHI BRONLARINI OLISH
  // ================================================================

  /**
   * Foydalanuvchi bronlarini olish
   */
  async getUserBookings(userId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;

    const [data, total] = await this.bookingRepository.findAndCount({
      where: { userId },
      relations: ['timeSlot', 'timeSlot.stadium'],
      order: { createdAt: 'DESC' },
      take: limit,
      skip,
    });

    return new PaginatedResult(data, total, page, limit);
  }

  // ================================================================
  // STADION EGASI: O'Z STADIONLARI BRONLARI
  // ================================================================

  /**
   * Stadion egasining barcha bronlarini olish.
   * Holat bo'yicha filtrlash imkoniyati bilan.
   */
  async getStadiumBookings(
    stadiumId: string,
    ownerId: string,
    status?: BookingStatus,
    page = 1,
    limit = 20,
  ) {
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId },
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    if (stadium.ownerId !== ownerId) {
      throw new ForbiddenException(
        "Faqat stadion egasi bronlarni ko'rishi mumkin",
      );
    }

    const skip = (page - 1) * limit;

    const qb = this.bookingRepository
      .createQueryBuilder('booking')
      .leftJoinAndSelect('booking.timeSlot', 'timeSlot')
      .leftJoinAndSelect('booking.user', 'user')
      .where('booking.stadiumId = :stadiumId', { stadiumId })
      .orderBy('booking.createdAt', 'DESC')
      .take(limit)
      .skip(skip);

    if (status) {
      qb.andWhere('booking.status = :status', { status });
    }

    const [data, total] = await qb.getManyAndCount();

    // Parol @Exclude() dekoratori + TransformInterceptor (instanceToPlain) orqali
    // avtomatik yashiriladi. Manual delete kerak emas.

    return new PaginatedResult(data, total, page, limit);
  }

  // ================================================================
  // VAQT OYNASI BOSHQARUVI
  // ================================================================

  /**
   * Vaqt oynasini o'chirish (faqat stadion egasi, band bo'lmagan)
   */
  async deleteTimeSlot(timeSlotId: string, userId: string) {
    const timeSlot = await this.timeSlotRepository.findOne({
      where: { id: timeSlotId },
      relations: ['stadium'],
    });

    if (!timeSlot) {
      throw new NotFoundException('Vaqt oynasi topilmadi');
    }

    if (timeSlot.stadium.ownerId !== userId) {
      throw new ForbiddenException(
        "Faqat stadion egasi vaqt oynalarini o'chirishi mumkin",
      );
    }

    if (timeSlot.status !== TimeSlotStatus.AVAILABLE) {
      throw new BadRequestException(
        "Band yoki hold vaqt oynasini o'chirib bo'lmaydi. Avval bronni bekor qiling.",
      );
    }

    await this.timeSlotRepository.remove(timeSlot);

    // Availability keshni tozalash — slot o'chirildi
    this.availabilityCache
      .invalidateDay(timeSlot.stadiumId, timeSlot.date)
      .catch(() => {});

    this.multiLevelCache
      .invalidateByPrefix(`bookings:timeslots:${timeSlot.stadiumId}:`)
      .catch(() => {});

    return { message: "Vaqt oynasi muvaffaqiyatli o'chirildi" };
  }

  /**
   * Vaqt oynasi holatini o'zgartirish (egasi tomonidan)
   */
  async updateTimeSlotStatus(
    timeSlotId: string,
    userId: string,
    status: TimeSlotStatus,
  ) {
    const timeSlot = await this.timeSlotRepository.findOne({
      where: { id: timeSlotId },
      relations: ['stadium'],
    });

    if (!timeSlot) {
      throw new NotFoundException('Vaqt oynasi topilmadi');
    }

    if (timeSlot.stadium.ownerId !== userId) {
      throw new ForbiddenException(
        "Faqat stadion egasi vaqt oynasi holatini o'zgartirishi mumkin",
      );
    }

    // HOLD faqat tizim tomonidan (createBooking) o'rnatiladi
    if (status === TimeSlotStatus.HOLD) {
      throw new BadRequestException(
        "HOLD holatini faqat tizim o'rnatishi mumkin (bron yaratilganda)",
      );
    }

    // HOLD yoki BOOKED holatdagi slotni faqat AVAILABLE ga qaytarish mumkin
    if (
      timeSlot.status !== TimeSlotStatus.AVAILABLE &&
      status !== TimeSlotStatus.AVAILABLE
    ) {
      throw new BadRequestException(
        'Band vaqt oynasini faqat AVAILABLE holatiga qaytarish mumkin',
      );
    }

    timeSlot.status = status;
    const saved = await this.timeSlotRepository.save(timeSlot);

    // Availability kesh yangilash
    this.availabilityCache
      .updateSlotInCache(
        timeSlot.stadiumId,
        timeSlot.date,
        timeSlot.startTime,
        status,
      )
      .catch(() => {});

    this.multiLevelCache
      .invalidateByPrefix(`bookings:timeslots:${timeSlot.stadiumId}:`)
      .catch(() => {});

    return saved;
  }
}
