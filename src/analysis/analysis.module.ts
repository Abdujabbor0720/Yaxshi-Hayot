/**
 * ============================================================================
 * ANALYSIS MODULE — Admin Chat Tahlil Tizimi
 * ============================================================================
 *
 * Komponentlar:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  AnalysisController — Admin REST API                           │
 * │  AnalysisService — Redlock + batch scanning + distribution     │
 * │  AnalysisDistributionProcessor — BullMQ fair distribution      │
 * │                                                                │
 * │  Entities:                                                     │
 * │  AnalysisSession — Tahlil sessiyasi                            │
 * │  AnalysisAssignment — Admin'ga tayinlangan shubhali chat       │
 * │                                                                │
 * │  Tashqi bog'lanishlar:                                         │
 * │  ChatModule → ChatRoom, Message, ConnectionManager             │
 * │  ModerationModule → GeminiModerationService (Gemini Flash)     │
 * │  BullMQ → Redis (analysis-distribution queue)                  │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Xavfsizlik:
 * - Redlock: Faqat 1 admin bir vaqtda tahlil qiladi
 * - Secret chatlar BUTUNLAY chiqariladi (E2EE — o'qib bo'lmaydi)
 * - Real-time progress faqat tashabbuskor admin ko'radi
 */

import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { AnalysisController } from './analysis.controller.js';
import { AnalysisService } from './analysis.service.js';
import {
  AnalysisDistributionProcessor,
  ANALYSIS_QUEUE_NAME,
} from './services/analysis-distribution.processor.js';
import { AnalysisSession } from './entities/analysis-session.entity.js';
import { AnalysisAssignment } from './entities/analysis-assignment.entity.js';
import { ChatRoom } from '../chat/entities/chat-room.entity.js';
import { Message } from '../chat/entities/message.entity.js';
import { User } from '../users/entities/user.entity.js';
import { ChatModule } from '../chat/chat.module.js';
import { ModerationModule } from '../moderation/moderation.module.js';

@Module({
  imports: [
    // Entitylar
    TypeOrmModule.forFeature([
      AnalysisSession,
      AnalysisAssignment,
      ChatRoom,
      Message,
      User,
    ]),

    // BullMQ — analysis-distribution queue
    BullModule.registerQueue({
      name: ANALYSIS_QUEUE_NAME,
      defaultJobOptions: {
        removeOnComplete: { age: 86_400, count: 5_000 },
        removeOnFail: { age: 7 * 86_400 },
      },
    }),

    // ChatModule — ConnectionManager, ChatRoom, Message
    forwardRef(() => ChatModule),

    // ModerationModule — GeminiModerationService
    forwardRef(() => ModerationModule),
  ],
  controllers: [AnalysisController],
  providers: [
    AnalysisService,
    AnalysisDistributionProcessor,
  ],
  exports: [AnalysisService],
})
export class AnalysisModule {}
