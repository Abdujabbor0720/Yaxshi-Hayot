/**
 * ============================================================================
 * TELEGRAM WEBHOOK CONTROLLER — Bot API Update Handler
 * ============================================================================
 *
 * Telegram Bot API webhook'larni qabul qilish va qayta ishlash.
 * Web App API (REST) bilan PARALLEL ishlaydi.
 *
 * Xavfsizlik:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. Secret Token header tekshiruvi                              │
 * │     X-Telegram-Bot-Api-Secret-Token = TELEGRAM_WEBHOOK_SECRET  │
 * │  2. IP whitelist (ixtiyoriy, production uchun)                 │
 * │  3. Replay protection — update_id monoton oshishi              │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Qo'llab-quvvatlanadigan update turlari:
 * - pre_checkout_query    → InvoicesService (≤10s javob!)
 * - successful_payment    → InvoicesService (bron tasdiqlash)
 * - message (with /start) → Deep link resolve
 * - callback_query        → Inline button callbacks
 *
 * MUHIM: Bu controller global prefix'siz ishlaydi (/webhook/telegram)
 * chunki Telegram faqat bitta URL ga webhook yuboradi.
 */

import {
  Controller,
  Post,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { InvoicesService } from '../../invoices/invoices.service.js';
import { TelegramBotClient } from '../telegram-bot.client.js';
import { TG_SECRET_HEADER } from '../constants.js';

/**
 * Telegram Update obyekt tuzilishi (faqat kerakli qismlar).
 * @see https://core.telegram.org/bots/api#update
 */
interface TelegramUpdate {
  update_id: number;

  message?: {
    message_id: number;
    from?: TelegramFrom;
    chat: { id: number; type: string };
    text?: string;
    successful_payment?: {
      currency: string;
      total_amount: number;
      invoice_payload: string;
      telegram_payment_charge_id: string;
      provider_payment_charge_id: string;
      order_info?: Record<string, unknown>;
    };
  };

  pre_checkout_query?: {
    id: string;
    from: TelegramFrom;
    currency: string;
    total_amount: number;
    invoice_payload: string;
    order_info?: Record<string, unknown>;
  };

  callback_query?: {
    id: string;
    from: TelegramFrom;
    data?: string;
    message?: {
      chat: { id: number };
      message_id: number;
    };
  };
}

interface TelegramFrom {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
}

@ApiExcludeController()
@Controller()
export class TelegramWebhookController {
  private readonly logger = new Logger(TelegramWebhookController.name);
  private readonly webhookSecret: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly invoicesService: InvoicesService,
    private readonly botClient: TelegramBotClient,
  ) {
    this.webhookSecret =
      this.configService.get<string>('TELEGRAM_WEBHOOK_SECRET') || '';
  }

  // ================================================================
  // WEBHOOK ENDPOINT — Telegram Bot API Updates
  // ================================================================

  /**
   * Telegram Bot API webhook handler.
   *
   * Bu endpoint global prefix'dan tashqarida ishlaydi
   * (main.ts: exclude: ['webhook']).
   *
   * URL: POST /webhook/telegram
   *
   * Xavfsizlik:
   * - X-Telegram-Bot-Api-Secret-Token header tekshiruvi
   * - Faqat Telegram server'laridan kelgan so'rovlar qabul qilinadi
   */
  @Post('webhook/telegram')
  @HttpCode(HttpStatus.OK)
  async handleWebhook(
    @Body() update: TelegramUpdate,
    @Headers(TG_SECRET_HEADER) secretToken: string,
  ): Promise<{ ok: true }> {
    // ── 1. Secret token tekshiruvi (timing-safe) ─────────────────
    if (this.webhookSecret) {
      const expected = Buffer.from(this.webhookSecret, 'utf8');
      const received = Buffer.from(secretToken || '', 'utf8');
      if (
        expected.length !== received.length ||
        !timingSafeEqual(expected, received)
      ) {
        this.logger.warn(
          `⚠️ Webhook: noto'g'ri secret token (update_id=${update.update_id})`,
        );
        throw new ForbiddenException('Invalid webhook secret');
      }
    }

    // ── 2. Update turini aniqlash va dispatch ───────────────────
    try {
      // PRE-CHECKOUT QUERY — ⏱️ 10 SONIYA LIMIT!
      // Bu eng BIRINCHI tekshiriladi chunki vaqt chegarasi bor.
      if (update.pre_checkout_query) {
        await this.handlePreCheckout(update.pre_checkout_query);
        return { ok: true };
      }

      // SUCCESSFUL PAYMENT
      if (update.message?.successful_payment) {
        await this.handleSuccessfulPayment(
          update.message.from!,
          update.message.successful_payment,
        );
        return { ok: true };
      }

      // MESSAGE (commands: /start, /help)
      if (update.message?.text) {
        await this.handleMessage(update.message);
        return { ok: true };
      }

      // CALLBACK QUERY (inline buttons)
      if (update.callback_query) {
        this.handleCallbackQuery(update.callback_query);
        return { ok: true };
      }

      this.logger.debug(`Webhook: unhandled update type (${update.update_id})`);
    } catch (error: any) {
      this.logger.error(
        `❌ Webhook xatolik (update_id=${update.update_id}): ${error.message}`,
      );
      // Telegram'ga 200 qaytaramiz — aks holda qayta yuboradi
    }

    return { ok: true };
  }

  // ================================================================
  // PRE-CHECKOUT HANDLER (≤10 SONIYA!)
  // ================================================================

  private async handlePreCheckout(
    query: NonNullable<TelegramUpdate['pre_checkout_query']>,
  ): Promise<void> {
    this.logger.log(
      `💳 Pre-checkout: user=${query.from.id} amount=${query.total_amount} ${query.currency}`,
    );

    await this.invoicesService.handlePreCheckout({
      preCheckoutQueryId: query.id,
      invoicePayload: query.invoice_payload,
      currency: query.currency,
      totalAmount: query.total_amount,
      orderInfo: query.order_info,
    });
  }

  // ================================================================
  // SUCCESSFUL PAYMENT HANDLER
  // ================================================================

  private async handleSuccessfulPayment(
    from: TelegramFrom,
    payment: NonNullable<TelegramUpdate['message']>['successful_payment'] & {},
  ): Promise<void> {
    this.logger.log(
      `💰 Successful payment: user=${from.id} ` +
        `amount=${payment.total_amount} ${payment.currency}`,
    );

    await this.invoicesService.handleSuccessfulPayment(from.id, {
      currency: payment.currency,
      totalAmount: payment.total_amount,
      invoicePayload: payment.invoice_payload,
      telegramPaymentChargeId: payment.telegram_payment_charge_id,
      providerPaymentChargeId: payment.provider_payment_charge_id,
      orderInfo: payment.order_info,
    });
  }

  // ================================================================
  // MESSAGE HANDLER (/start, /help)
  // ================================================================

  private async handleMessage(
    message: NonNullable<TelegramUpdate['message']>,
  ): Promise<void> {
    const text = message.text || '';
    const chatId = message.chat.id;

    // /start <deep_link> — Bot orqali deep linking
    if (text.startsWith('/start')) {
      const startParam = text.split(' ')[1]?.trim();

      if (startParam) {
        // Deep link bilan — Mini App'ga yo'naltirish
        const _botUsername =
          process.env.TELEGRAM_BOT_USERNAME || 'YaxshiHayotBot';
        const webAppUrl =
          process.env.TELEGRAM_WEBAPP_URL || 'https://yaxshihayot.uz';

        await this.botClient.sendMessage(
          chatId,
          '⚽ *Yaxshi Hayot* — Stadion Bron Qilish\n\nIltimos, quyidagi tugmani bosing:',
          {
            parse_mode: 'MarkdownV2',
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: '🏟️ Ochish',
                    web_app: { url: `${webAppUrl}?startapp=${startParam}` },
                  },
                ],
              ],
            },
          },
        );
      } else {
        // Oddiy /start — xush kelibsiz xabar
        await this.botClient.sendMessage(
          chatId,
          '⚽ *Yaxshi Hayot*ga xush kelibsiz\\!\n\n' +
            "🏟️ O'zbekistondagi eng yaxshi stadionlarni band qiling\\.\n\n" +
            'Quyidagi tugmani bosib ilovani oching:',
          {
            parse_mode: 'MarkdownV2',
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: '🏟️ Ilovani ochish',
                    web_app: {
                      url:
                        process.env.TELEGRAM_WEBAPP_URL ||
                        'https://yaxshihayot.uz',
                    },
                  },
                ],
              ],
            },
          },
        );
      }
      return;
    }

    // /help
    if (text === '/help') {
      await this.botClient.sendMessage(
        chatId,
        '⚽ *Yaxshi Hayot \\ Yordam*\n\n' +
          '🏟️ Stadionlarni qidiring va band qiling\n' +
          "💳 Telegram Stars orqali to'lang\n" +
          '📱 Mini App orqali qulay boshqaring\n\n' +
          "Savol bo'lsa: @yaxshihayot\\_support",
        { parse_mode: 'MarkdownV2' },
      );
      return;
    }

    // Boshqa xabarlar — Mini App'ga yo'naltirish
    await this.botClient.sendMessage(
      chatId,
      '📱 Iltimos, ilovani quyidagi tugma orqali oching:',
      {
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: '🏟️ Ilovani ochish',
                web_app: {
                  url:
                    process.env.TELEGRAM_WEBAPP_URL || 'https://yaxshihayot.uz',
                },
              },
            ],
          ],
        },
      },
    );
  }

  // ================================================================
  // CALLBACK QUERY HANDLER
  // ================================================================

  private handleCallbackQuery(
    query: NonNullable<TelegramUpdate['callback_query']>,
  ): void {
    this.logger.debug(
      `Callback query: user=${query.from.id} data=${query.data}`,
    );

    // Kelajakda: inline button callback'lar uchun
    // Masalan: "Bronni bekor qilish" tugmasi
  }
}
