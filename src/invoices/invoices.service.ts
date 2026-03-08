/**
 * ============================================================================
 * INVOICES SERVICE — Telegram Payments Biznes Mantiq
 * ============================================================================
 *
 * Telegram Bot Payments integratsiyasi:
 *
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  MUHIM: Pre-checkout query ≤ 10 SONIYA ichida javob!           │
 * │                                                                │
 * │  createForBooking():                                           │
 * │    1. Bron tekshiruvi (PENDING status bo'lishi kerak)          │
 * │    2. Invoice yaratish + Telegram API createInvoiceLink()      │
 * │    3. Invoice link → foydalanuvchiga yuboriladi                │
 * │                                                                │
 * │  handlePreCheckout():                                          │
 * │    1. ⏱️ 10 SONIYA LIMIT! Redis'da invoice tekshiriladi        │
 * │    2. Payload + summa + valyuta mos kelishini tekshirish       │
 * │    3. answerPreCheckoutQuery(ok=true) → Telegram API           │
 * │    4. DB yangilanishi ASYNC (BullMQ orqali)                    │
 * │                                                                │
 * │  handleSuccessfulPayment():                                    │
 * │    1. Invoice → PAID holatiga o'tkazish                        │
 * │    2. Bron → ACCEPTED holatiga o'tkazish                       │
 * │    3. BullMQ: Foydalanuvchiga tasdiqlash xabari                │
 * └─────────────────────────────────────────────────────────────────┘
 */

import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  Inject,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectQueue } from '@nestjs/bullmq';
import { Repository } from 'typeorm';
import type { Queue } from 'bullmq';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Invoice, InvoiceStatus } from './entities/invoice.entity.js';
import { Booking, BookingStatus } from '../bookings/entities/booking.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { TelegramBotClient } from '../telegram/telegram-bot.client.js';
import {
  TG_NOTIFICATIONS_QUEUE,
  JOB_PAYMENT_SUCCESS,
} from '../telegram/constants.js';
import type {
  PreCheckoutDto,
  SuccessfulPaymentDto,
} from '../telegram/dto/index.js';

/** Invoice kesh prefiksi (pre-checkout validatsiya uchun) */
const INVOICE_CACHE_PREFIX = 'invoice:';
/** Invoice kesh TTL: 72 soat */
const INVOICE_CACHE_TTL = 72 * 60 * 60 * 1000;
/** Invoice muddati: 72 soat */
const INVOICE_EXPIRY_HOURS = 72;

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    @InjectRepository(Invoice)
    private readonly invoiceRepository: Repository<Invoice>,
    @InjectRepository(Booking)
    private readonly bookingRepository: Repository<Booking>,
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    @InjectQueue(TG_NOTIFICATIONS_QUEUE)
    private readonly notificationsQueue: Queue,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
    private readonly botClient: TelegramBotClient,
  ) {}

  // ================================================================
  // INVOICE YARATISH — Bron uchun to'lov
  // ================================================================

  /**
   * Bron uchun to'lov invoice'ni yaratish.
   *
   * 1. Bron va stadion mavjudligini tekshirish
   * 2. Narxni hisoblash (stadion narxi × vaqt soatlari)
   * 3. Telegram API: createInvoiceLink()
   * 4. DB: Invoice saqlash
   * 5. Redis: Pre-checkout validatsiya uchun kesh
   *
   * @param userId — to'lov qiluvchi foydalanuvchi ID
   * @param bookingId — tegishli bron ID
   */
  async createForBooking(
    userId: string,
    bookingId: string,
  ): Promise<{ invoice: Invoice; invoiceLink: string }> {
    // ── 1. Bron tekshiruvi ──────────────────────────────────────
    const booking = await this.bookingRepository.findOne({
      where: { id: bookingId, userId },
      relations: ['timeSlot'],
    });

    if (!booking) {
      throw new NotFoundException('Bron topilmadi yoki sizga tegishli emas');
    }

    if (booking.status !== BookingStatus.PENDING) {
      throw new BadRequestException(
        `Faqat PENDING holatdagi bron uchun to'lov yaratish mumkin (hozirgi: ${booking.status})`,
      );
    }

    // Mavjud to'lanmagan invoice tekshirish
    const existingInvoice = await this.invoiceRepository.findOne({
      where: {
        bookingId,
        status: InvoiceStatus.SENT,
      },
    });

    if (existingInvoice && existingInvoice.invoiceLink) {
      return {
        invoice: existingInvoice,
        invoiceLink: existingInvoice.invoiceLink,
      };
    }

    // ── 2. Stadion va narx ──────────────────────────────────────
    const stadium = await this.stadiumRepository.findOne({
      where: { id: booking.stadiumId },
      select: ['id', 'name', 'pricePerHour', 'address'],
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    // Vaqt farqi soatda
    const startTime = booking.timeSlot?.startTime;
    const endTime = booking.timeSlot?.endTime;
    let hours = 1; // default 1 soat

    if (startTime && endTime) {
      const [sh, sm] = startTime.split(':').map(Number);
      const [eh, em] = endTime.split(':').map(Number);
      hours = Math.max(1, (eh * 60 + em - sh * 60 - sm) / 60);
    }

    // UZS — eng kichik birlik (tiyin). 1 UZS = 100 tiyin.
    // Telegram Stars uchun: amount stars sifatida (1 Star = 1 unit)
    const pricePerHour = Math.round(Number(stadium.pricePerHour) * 100);
    const totalAmount = pricePerHour * hours;

    // ── 3. Invoice yaratish (DB) ────────────────────────────────
    const payload = `booking_${bookingId}_${Date.now()}`;
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + INVOICE_EXPIRY_HOURS);

    const invoice = this.invoiceRepository.create({
      payload,
      currency: 'XTR', // Telegram Stars
      totalAmount: String(totalAmount),
      title: `⚽ ${stadium.name}`,
      description: `Stadion bron: ${stadium.name}, ${stadium.address}. ${hours} soat.`,
      status: InvoiceStatus.DRAFT,
      userId,
      bookingId,
      expiresAt,
    });

    const savedInvoice = await this.invoiceRepository.save(invoice);

    // ── 4. Telegram API: Invoice link ───────────────────────────
    const linkResponse = await this.botClient.createInvoiceLink({
      title: invoice.title,
      description: invoice.description,
      payload: invoice.payload,
      currency: 'XTR', // Telegram Stars
      prices: [
        { label: `${stadium.name} — ${hours} soat`, amount: totalAmount },
      ],
    });

    if (!linkResponse.ok || !linkResponse.result) {
      this.logger.error(
        `❌ Invoice link yaratib bo'lmadi: ${linkResponse.description}`,
      );
      throw new BadRequestException(
        "To'lov havolasini yaratishda xatolik. Qaytadan urinib ko'ring.",
      );
    }

    // ── 5. Invoice yangilash ────────────────────────────────────
    savedInvoice.invoiceLink = linkResponse.result;
    savedInvoice.status = InvoiceStatus.SENT;
    await this.invoiceRepository.save(savedInvoice);

    // ── 6. Redis kesh (pre-checkout validatsiya uchun) ──────────
    await this.cacheManager.set(
      `${INVOICE_CACHE_PREFIX}${payload}`,
      {
        invoiceId: savedInvoice.id,
        userId,
        bookingId,
        currency: 'XTR',
        totalAmount,
      },
      INVOICE_CACHE_TTL,
    );

    this.logger.log(
      `💳 Invoice yaratildi: ${savedInvoice.id.slice(0, 8)}... ` +
        `booking=${bookingId.slice(0, 8)}... amount=${totalAmount} XTR`,
    );

    return {
      invoice: savedInvoice,
      invoiceLink: linkResponse.result,
    };
  }

  // ================================================================
  // PRE-CHECKOUT — ≤10 SONIYA JAVOB!
  // ================================================================

  /**
   * Telegram pre_checkout_query ni qayta ishlash.
   *
   * ⏱️ MUHIM: Bu metod 10 soniya ichida tugashi SHART!
   * Aks holda Telegram to'lovni avtomatik bekor qiladi.
   *
   * Strategiya:
   * 1. Redis'dan invoice ma'lumotlarini olish (DB query EMAS — tezroq)
   * 2. Payload, valyuta, summa mos kelishini tekshirish
   * 3. answerPreCheckoutQuery(ok=true) — DARHOL
   * 4. DB yangilash — KEYIN (async, background)
   *
   * @param dto — Telegram'dan kelgan pre_checkout_query ma'lumotlari
   */
  async handlePreCheckout(dto: PreCheckoutDto): Promise<void> {
    const startTime = Date.now();

    // ── 1. Redis'dan invoice tekshirish (≈1ms) ─────────────────
    const cached = await this.cacheManager.get<{
      invoiceId: string;
      userId: string;
      bookingId: string;
      currency: string;
      totalAmount: number;
    }>(`${INVOICE_CACHE_PREFIX}${dto.invoicePayload}`);

    if (!cached) {
      // Invoice topilmadi — rad etish
      await this.botClient.answerPreCheckoutQuery(
        dto.preCheckoutQueryId,
        false,
        "To'lov muddati tugagan. Iltimos, yangi invoice yarating.",
      );
      this.logger.warn(
        `⚠️ Pre-checkout: invoice topilmadi (payload=${dto.invoicePayload.slice(0, 20)}...)`,
      );
      return;
    }

    // ── 2. Valyuta va summa tekshiruvi ──────────────────────────
    if (
      cached.currency !== dto.currency ||
      cached.totalAmount !== dto.totalAmount
    ) {
      await this.botClient.answerPreCheckoutQuery(
        dto.preCheckoutQueryId,
        false,
        "To'lov ma'lumotlari mos kelmadi. Iltimos, qaytadan urinib ko'ring.",
      );
      this.logger.warn(
        `⚠️ Pre-checkout: summa/valyuta nomuvofiq ` +
          `(kutilgan: ${cached.totalAmount} ${cached.currency}, kelgan: ${dto.totalAmount} ${dto.currency})`,
      );
      return;
    }

    // ── 3. DARHOL javob — ok=true (< 10 soniya!) ───────────────
    const _answerResult = await this.botClient.answerPreCheckoutQuery(
      dto.preCheckoutQueryId,
      true,
    );

    const elapsed = Date.now() - startTime;
    this.logger.log(
      `✅ Pre-checkout TASDIQLANDI: invoice=${cached.invoiceId.slice(0, 8)}... ` +
        `${elapsed}ms (limit: 10000ms, margin: ${10000 - elapsed}ms)`,
    );

    // ── 4. DB yangilash — ASYNC (10s limitga ta'sir qilmaydi) ──
    this.invoiceRepository
      .update(cached.invoiceId, {
        status: InvoiceStatus.PRE_CHECKOUT,
        preCheckoutAt: new Date(),
      })
      .catch((err) => {
        this.logger.error(`❌ Pre-checkout DB update xatolik: ${err.message}`);
      });
  }

  // ================================================================
  // SUCCESSFUL PAYMENT — To'lov muvaffaqiyatli
  // ================================================================

  /**
   * Telegram successful_payment ni qayta ishlash.
   *
   * 1. Invoice → PAID holatiga o'tkazish
   * 2. Bron → ACCEPTED holatiga o'tkazish (agar PENDING bo'lsa)
   * 3. BullMQ: Foydalanuvchiga tasdiqlash xabari
   */
  async handleSuccessfulPayment(
    telegramUserId: number,
    dto: SuccessfulPaymentDto,
  ): Promise<void> {
    // ── 1. Invoice topish ───────────────────────────────────────
    const invoice = await this.invoiceRepository.findOne({
      where: { payload: dto.invoicePayload },
    });

    if (!invoice) {
      this.logger.error(
        `❌ Successful payment: invoice topilmadi (payload=${dto.invoicePayload})`,
      );
      return;
    }

    if (invoice.status === InvoiceStatus.PAID) {
      this.logger.warn(`⚠️ Duplicate payment ignored: ${invoice.id}`);
      return;
    }

    // ── 2. Invoice → PAID ───────────────────────────────────────
    invoice.status = InvoiceStatus.PAID;
    invoice.telegramPaymentId = dto.telegramPaymentChargeId;
    invoice.providerPaymentId = dto.providerPaymentChargeId;
    invoice.paidAt = new Date();
    await this.invoiceRepository.save(invoice);

    // ── 3. Bron → ACCEPTED (agar PENDING) ───────────────────────
    if (invoice.bookingId) {
      const booking = await this.bookingRepository.findOne({
        where: { id: invoice.bookingId },
      });

      if (booking && booking.status === BookingStatus.PENDING) {
        booking.status = BookingStatus.ACCEPTED;
        booking.decidedAt = new Date();
        booking.decisionReason =
          "Telegram Stars to'lov orqali avtomatik tasdiqlandi";
        await this.bookingRepository.save(booking);

        this.logger.log(
          `✅ Bron avtomatik tasdiqlandi: ${booking.id.slice(0, 8)}... (to'lov: ${invoice.id.slice(0, 8)}...)`,
        );
      }
    }

    // ── 4. BullMQ: Tasdiqlash xabari ────────────────────────────
    await this.notificationsQueue.add(
      JOB_PAYMENT_SUCCESS,
      {
        telegramId: String(telegramUserId),
        invoiceId: invoice.id,
        bookingId: invoice.bookingId,
        amount: invoice.totalAmount,
        currency: invoice.currency,
        stadiumTitle: invoice.title,
      },
      {
        removeOnComplete: { age: 86_400 },
        removeOnFail: { age: 7 * 86_400 },
        attempts: 3,
        backoff: { type: 'exponential', delay: 2_000 },
      },
    );

    // Redis keshni tozalash
    await this.cacheManager.del(`${INVOICE_CACHE_PREFIX}${dto.invoicePayload}`);

    this.logger.log(
      `💰 To'lov muvaffaqiyatli: invoice=${invoice.id.slice(0, 8)}... ` +
        `tgUser=${telegramUserId} amount=${invoice.totalAmount} ${invoice.currency}`,
    );
  }

  // ================================================================
  // FOYDALANUVCHI SO'ROVLARI
  // ================================================================

  /** Foydalanuvchining to'lov tarixini olish */
  async getUserInvoices(
    userId: string,
    page = 1,
    limit = 20,
  ): Promise<{ data: Invoice[]; total: number }> {
    const [data, total] = await this.invoiceRepository.findAndCount({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: Math.min(limit, 50),
      skip: (page - 1) * limit,
      relations: ['booking'],
    });

    return { data, total };
  }

  /** Bitta invoice ma'lumotlari */
  async getInvoiceById(invoiceId: string, userId: string): Promise<Invoice> {
    const invoice = await this.invoiceRepository.findOne({
      where: { id: invoiceId, userId },
      relations: ['booking'],
    });

    if (!invoice) {
      throw new NotFoundException("To'lov topilmadi");
    }

    return invoice;
  }
}
