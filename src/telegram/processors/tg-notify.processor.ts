/**
 * ============================================================================
 * TELEGRAM NOTIFICATIONS PROCESSOR — BullMQ Worker
 * ============================================================================
 *
 * Telegram Bot xabarnomalarni asinxron yuborish.
 * Bu processor API javob vaqtini < 100ms ushlab turadi —
 * barcha Telegram Bot API chaqiruvlari navbat orqali ishlaydi.
 *
 * Qo'llab-quvvatlanadigan job turlari:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  JOB_PAYMENT_SUCCESS   → "To'lov muvaffaqiyatli!" xabari       │
 * │  JOB_BOOKING_CONFIRMED → "Bron tasdiqlandi!" xabari             │
 * │  JOB_BOOKING_REJECTED  → "Bron rad etildi" xabari              │
 * │  JOB_BOOKING_CANCELLED → "Bron bekor qilindi" xabari           │
 * │  JOB_PAYMENT_REFUND    → "To'lov qaytarildi" xabari            │
 * │  JOB_WELCOME           → "Xush kelibsiz!" xabari               │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Har bir job TelegramBotClient.sendMessage() orqali ishlaydi.
 * Retry: 3 urinish, exponential backoff (2s, 4s, 8s).
 */

import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { TelegramBotClient } from '../telegram-bot.client.js';
import {
  TG_NOTIFICATIONS_QUEUE,
  JOB_PAYMENT_SUCCESS,
  JOB_BOOKING_CONFIRMED,
  JOB_BOOKING_REJECTED,
  JOB_BOOKING_CANCELLED,
  JOB_PAYMENT_REFUND,
  JOB_WELCOME,
} from '../constants.js';

// ── Job Data interfeyslari ──────────────────────────────────────

interface PaymentSuccessData {
  telegramId: string;
  invoiceId: string;
  bookingId: string | null;
  amount: string;
  currency: string;
  stadiumTitle: string;
}

interface BookingNotificationData {
  telegramId: string;
  bookingId: string;
  stadiumName: string;
  date?: string;
  time?: string;
  reason?: string;
}

interface PaymentRefundData {
  telegramId: string;
  invoiceId: string;
  amount: string;
  currency: string;
  stadiumTitle: string;
}

interface WelcomeData {
  telegramId: string;
  firstName: string;
}

type NotificationData =
  | PaymentSuccessData
  | BookingNotificationData
  | PaymentRefundData
  | WelcomeData;

@Processor(TG_NOTIFICATIONS_QUEUE, {
  concurrency: 5,
  limiter: {
    max: 25, // Telegram limit: 30 msg/sec per bot
    duration: 1000, // 1 soniya ichida max 25 ta
  },
})
export class TgNotifyProcessor extends WorkerHost {
  private readonly logger = new Logger(TgNotifyProcessor.name);

  constructor(private readonly botClient: TelegramBotClient) {
    super();
  }

  async process(job: Job<NotificationData>): Promise<void> {
    const startTime = Date.now();

    try {
      switch (job.name) {
        case JOB_PAYMENT_SUCCESS:
          await this.sendPaymentSuccess(job.data as PaymentSuccessData);
          break;
        case JOB_BOOKING_CONFIRMED:
          await this.sendBookingConfirmed(job.data as BookingNotificationData);
          break;
        case JOB_BOOKING_REJECTED:
          await this.sendBookingRejected(job.data as BookingNotificationData);
          break;
        case JOB_BOOKING_CANCELLED:
          await this.sendBookingCancelled(job.data as BookingNotificationData);
          break;
        case JOB_PAYMENT_REFUND:
          await this.sendPaymentRefund(job.data as PaymentRefundData);
          break;
        case JOB_WELCOME:
          await this.sendWelcome(job.data as WelcomeData);
          break;
        default:
          this.logger.warn(`⚠️ Noma'lum job turi: ${job.name}`);
      }

      this.logger.debug(
        `✅ ${job.name} yuborildi (${Date.now() - startTime}ms)`,
      );
    } catch (error: any) {
      this.logger.error(
        `❌ ${job.name} xatolik (attempt ${job.attemptsMade + 1}/3): ${error.message}`,
      );
      throw error; // BullMQ retry qiladi
    }
  }

  // ================================================================
  // TO'LOV MUVAFFAQIYATLI
  // ================================================================

  private async sendPaymentSuccess(data: PaymentSuccessData): Promise<void> {
    const text =
      `✅ *To'lov muvaffaqiyatli\\!*\n\n` +
      `🏟️ ${this.escapeMarkdown(data.stadiumTitle)}\n` +
      `💰 ${data.amount} ${data.currency}\n\n` +
      `📋 Bron avtomatik tasdiqlandi\\. Yaxshi o'yin\\!`;

    await this.botClient.sendMessage(data.telegramId, text, {
      parse_mode: 'MarkdownV2',
      reply_markup: this.getAppButton(),
    });
  }

  // ================================================================
  // BRON TASDIQLANDI
  // ================================================================

  private async sendBookingConfirmed(
    data: BookingNotificationData,
  ): Promise<void> {
    let text =
      `✅ *Bron tasdiqlandi\\!*\n\n` +
      `🏟️ ${this.escapeMarkdown(data.stadiumName)}`;

    if (data.date) {
      text += `\n📅 ${this.escapeMarkdown(data.date)}`;
    }
    if (data.time) {
      text += `\n🕐 ${this.escapeMarkdown(data.time)}`;
    }

    text += `\n\n⚽ Yaxshi o'yin tillaymiz\\!`;

    await this.botClient.sendMessage(data.telegramId, text, {
      parse_mode: 'MarkdownV2',
      reply_markup: this.getAppButton(),
    });
  }

  // ================================================================
  // BRON RAD ETILDI
  // ================================================================

  private async sendBookingRejected(
    data: BookingNotificationData,
  ): Promise<void> {
    let text =
      `❌ *Bron rad etildi*\n\n` +
      `🏟️ ${this.escapeMarkdown(data.stadiumName)}`;

    if (data.reason) {
      text += `\n📝 Sabab: ${this.escapeMarkdown(data.reason)}`;
    }

    text += `\n\nBoshqa vaqtni tanlang:`;

    await this.botClient.sendMessage(data.telegramId, text, {
      parse_mode: 'MarkdownV2',
      reply_markup: this.getAppButton(),
    });
  }

  // ================================================================
  // BRON BEKOR QILINDI
  // ================================================================

  private async sendBookingCancelled(
    data: BookingNotificationData,
  ): Promise<void> {
    let text =
      `🚫 *Bron bekor qilindi*\n\n` +
      `🏟️ ${this.escapeMarkdown(data.stadiumName)}`;

    if (data.reason) {
      text += `\n📝 Sabab: ${this.escapeMarkdown(data.reason)}`;
    }

    await this.botClient.sendMessage(data.telegramId, text, {
      parse_mode: 'MarkdownV2',
    });
  }

  // ================================================================
  // TO'LOV QAYTARILDI (REFUND)
  // ================================================================

  private async sendPaymentRefund(data: PaymentRefundData): Promise<void> {
    const text =
      `💸 *To'lov qaytarildi*\n\n` +
      `🏟️ ${this.escapeMarkdown(data.stadiumTitle)}\n` +
      `💰 ${data.amount} ${data.currency}\n\n` +
      `Mablag' Telegram Stars balansingizga qaytdi\\.`;

    await this.botClient.sendMessage(data.telegramId, text, {
      parse_mode: 'MarkdownV2',
    });
  }

  // ================================================================
  // XUSH KELIBSIZ
  // ================================================================

  private async sendWelcome(data: WelcomeData): Promise<void> {
    const text =
      `👋 *Xush kelibsiz, ${this.escapeMarkdown(data.firstName)}\\!*\n\n` +
      `⚽ *Yaxshi Hayot* — O'zbekistondagi eng yaxshi stadionlarni band qiling\\.\n\n` +
      `🏟️ Stadion tanlang\n` +
      `📅 Vaqt belgilang\n` +
      `💳 Telegram Stars bilan to'lang\n\n` +
      `Quyidagi tugmani bosib boshlang:`;

    await this.botClient.sendMessage(data.telegramId, text, {
      parse_mode: 'MarkdownV2',
      reply_markup: this.getAppButton(),
    });
  }

  // ================================================================
  // HELPERS
  // ================================================================

  /**
   * MarkdownV2 uchun maxsus belgilarni escape qilish.
   * @see https://core.telegram.org/bots/api#markdownv2-style
   */
  private escapeMarkdown(text: string): string {
    return text.replace(/([_*[\]()~`>#+\-=|{}.!\\])/g, '\\$1');
  }

  /** Mini App ochish tugmasi */
  private getAppButton() {
    const webAppUrl =
      process.env.TELEGRAM_WEBAPP_URL || 'https://yaxshihayot.uz';
    return {
      inline_keyboard: [
        [
          {
            text: '📱 Ilovani ochish',
            web_app: { url: webAppUrl },
          },
        ],
      ],
    };
  }
}
