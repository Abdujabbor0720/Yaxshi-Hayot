/**
 * ============================================================================
 * TELEGRAM MODULE — Bot API, Deep Linking, Webhook, Notifications
 * ============================================================================
 *
 * Telegram bilan bog'liq barcha funksionallik:
 *
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  TelegramBotClient     → Bot API HTTP wrapper                   │
 * │  DeepLinkService       → start_param resolve + share link       │
 * │  TgNotifyProcessor     → BullMQ: bot xabarnomalar yuborish      │
 * │  TelegramController    → Deep link & share link endpoints       │
 * │  TelegramWebhookCtrl   → Webhook: pre_checkout, payments, /start│
 * └─────────────────────────────────────────────────────────────────┘
 *
 * InvoicesModule bilan circular dependency:
 *   TelegramModule ←→ InvoicesModule (forwardRef)
 *   Webhook controller → InvoicesService (pre_checkout, payment)
 *   InvoicesService → TelegramBotClient (createInvoiceLink)
 */

import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { TelegramBotClient } from './telegram-bot.client.js';
import { DeepLinkService } from './deep-link.service.js';
import { TelegramController } from './telegram.controller.js';
import { TelegramWebhookController } from './webhook/telegram-webhook.controller.js';
import { TgNotifyProcessor } from './processors/tg-notify.processor.js';
import { InvoicesModule } from '../invoices/invoices.module.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { TG_NOTIFICATIONS_QUEUE } from './constants.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Stadium]),
    BullModule.registerQueue({
      name: TG_NOTIFICATIONS_QUEUE,
      defaultJobOptions: {
        removeOnComplete: { age: 86_400, count: 10_000 },
        removeOnFail: { age: 7 * 86_400 },
        attempts: 3,
        backoff: { type: 'exponential', delay: 2_000 },
      },
    }),
    forwardRef(() => InvoicesModule),
  ],
  controllers: [TelegramController, TelegramWebhookController],
  providers: [TelegramBotClient, DeepLinkService, TgNotifyProcessor],
  exports: [TelegramBotClient, DeepLinkService],
})
export class TelegramModule {}
