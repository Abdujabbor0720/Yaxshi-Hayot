/**
 * ============================================================================
 * TELEGRAM BOT API CLIENT — HTTP Wrapper
 * ============================================================================
 *
 * Telegram Bot API bilan ishlash uchun yengil HTTP client.
 * Faqat kerakli metodlar — ortiqcha dependency yo'q (telegraf, grammy kerak emas).
 *
 * Ishlatiladigan metodlar:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  sendMessage       — Foydalanuvchiga matn xabar yuborish       │
 * │  answerPreCheckout — Pre-checkout query'ga javob (≤10 soniya)   │
 * │  setWebhook        — Bot webhook URL ni o'rnatish               │
 * │  deleteWebhook     — Bot webhook'ni o'chirish                   │
 * │  createInvoiceLink — Telegram Payment invoice havolasi          │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TG_API_BASE } from './constants.js';

/** Telegram sendMessage uchun InlineKeyboardMarkup */
export interface InlineKeyboardButton {
  text: string;
  url?: string;
  callback_data?: string;
  web_app?: { url: string };
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

/** Telegram Bot API javob tuzilishi */
interface TgApiResponse<T = any> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

/** Telegram LabeledPrice — to'lov uchun narx qatori */
export interface LabeledPrice {
  label: string;
  /** Narx — eng kichik birlikda (1 UZS = 100 tiyin bo'lsa, 50000 UZS = 5000000) */
  amount: number;
}

@Injectable()
export class TelegramBotClient implements OnModuleInit {
  private readonly logger = new Logger(TelegramBotClient.name);
  private botToken = '';
  private apiBase = '';

  constructor(private readonly configService: ConfigService) {}

  onModuleInit() {
    this.botToken = this.configService.get<string>('TELEGRAM_BOT_TOKEN') || '';
    this.apiBase = `${TG_API_BASE}${this.botToken}`;

    if (!this.botToken) {
      this.logger.warn('⚠️ TELEGRAM_BOT_TOKEN topilmadi — Bot API ishlamaydi');
    }
  }

  // ================================================================
  // CORE: API CALL
  // ================================================================

  /**
   * Telegram Bot API ga so'rov yuborish.
   * Timeout: 8 soniya (pre-checkout uchun 10s limitdan xavfsiz margin).
   */
  private async call<T = any>(
    method: string,
    body: Record<string, unknown>,
  ): Promise<TgApiResponse<T>> {
    if (!this.botToken) {
      this.logger.warn(`Bot API call skip (token yo'q): ${method}`);
      return { ok: false, description: 'Bot token not configured' };
    }

    const url = `${this.apiBase}/${method}`;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8_000),
      });

      const data = (await res.json()) as TgApiResponse<T>;

      if (!data.ok) {
        this.logger.warn(
          `⚠️ Bot API xatolik [${method}]: ${data.error_code} — ${data.description}`,
        );
      }

      return data;
    } catch (error: any) {
      this.logger.error(
        `❌ Bot API [${method}] network xatolik: ${error.message}`,
      );
      return { ok: false, description: error.message };
    }
  }

  // ================================================================
  // MESSAGING
  // ================================================================

  /**
   * Foydalanuvchiga matn xabar yuborish.
   *
   * @param chatId — Telegram chat ID (= telegramId)
   * @param text — Xabar matni (MarkdownV2 yoki HTML)
   * @param extra — Qo'shimcha parametrlar (reply_markup, parse_mode, ...)
   */
  async sendMessage(
    chatId: string | number,
    text: string,
    extra?: {
      parse_mode?: 'HTML' | 'MarkdownV2';
      reply_markup?: InlineKeyboardMarkup;
      disable_notification?: boolean;
    },
  ): Promise<TgApiResponse> {
    return this.call('sendMessage', {
      chat_id: chatId,
      text,
      ...extra,
    });
  }

  // ================================================================
  // PAYMENTS
  // ================================================================

  /**
   * Pre-checkout query'ga javob — MUHIM: ≤10 soniya ichida!
   *
   * Telegram foydalanuvchi "Pay" tugmasini bosgandan keyin,
   * bot 10 soniya ichida bu query'ga javob berishi SHART.
   * Aks holda to'lov avtomatik bekor qilinadi.
   *
   * @param preCheckoutQueryId — Telegram'dan kelgan query ID
   * @param ok — true = to'lovga ruxsat, false = rad etish
   * @param errorMessage — ok=false bo'lganda xatolik sababi
   */
  async answerPreCheckoutQuery(
    preCheckoutQueryId: string,
    ok: boolean,
    errorMessage?: string,
  ): Promise<TgApiResponse> {
    return this.call('answerPreCheckoutQuery', {
      pre_checkout_query_id: preCheckoutQueryId,
      ok,
      ...(errorMessage ? { error_message: errorMessage } : {}),
    });
  }

  /**
   * Telegram Payment invoice havolasi yaratish.
   * Foydalanuvchi bu havola orqali to'lovni amalga oshirishi mumkin.
   */
  async createInvoiceLink(params: {
    title: string;
    description: string;
    payload: string;
    currency: string;
    prices: LabeledPrice[];
    provider_token?: string;
    photo_url?: string;
    photo_width?: number;
    photo_height?: number;
    need_name?: boolean;
    need_phone_number?: boolean;
    need_email?: boolean;
    is_flexible?: boolean;
  }): Promise<TgApiResponse<string>> {
    return this.call<string>('createInvoiceLink', params);
  }

  // ================================================================
  // WEBHOOK
  // ================================================================

  /**
   * Bot webhook URL ni o'rnatish.
   *
   * @param url — Webhook URL (HTTPS!)
   * @param secretToken — Secret token (X-Telegram-Bot-Api-Secret-Token header)
   */
  async setWebhook(
    url: string,
    secretToken: string,
    options?: {
      max_connections?: number;
      allowed_updates?: string[];
      drop_pending_updates?: boolean;
    },
  ): Promise<TgApiResponse> {
    return this.call('setWebhook', {
      url,
      secret_token: secretToken,
      max_connections: options?.max_connections ?? 40,
      allowed_updates: options?.allowed_updates ?? [
        'message',
        'pre_checkout_query',
        'successful_payment',
        'callback_query',
      ],
      drop_pending_updates: options?.drop_pending_updates ?? false,
    });
  }

  /** Webhook'ni o'chirish */
  async deleteWebhook(dropPending = false): Promise<TgApiResponse> {
    return this.call('deleteWebhook', {
      drop_pending_updates: dropPending,
    });
  }

  /** Webhook holati */
  async getWebhookInfo(): Promise<TgApiResponse> {
    return this.call('getWebhookInfo', {});
  }

  /** Bot token mavjudligini tekshirish */
  isConfigured(): boolean {
    return !!this.botToken;
  }
}
