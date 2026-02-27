/**
 * ============================================================================
 * ANALYSIS DISTRIBUTION PROCESSOR — BullMQ Fair Distribution
 * ============================================================================
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  Admin "Tahlil tugadi" → AnalysisService.finishAnalysis()     │
 * │                              ↓                                 │
 * │  total_suspicious / online_admins = fair share                 │
 * │                              ↓                                 │
 * │  BullMQ 'analysis-distribution' queue                         │
 * │    ├── distribute: admin'ga yangi assignment xabari            │
 * │    └── redistribute: offline admin'dan qaytgan task            │
 * │                                                                │
 * │  1 suspicious chat = 1 specific admin — NO DUPLICATES         │
 * │  Admin offline → task RETURNED → queue'ga qaytadi             │
 * │  BullMQ ack/nack — ishonchli yetkazish                        │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, Inject, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import type { Job } from 'bullmq';
import {
  AnalysisAssignment,
  AssignmentStatus,
} from '../entities/analysis-assignment.entity.js';
import { User, UserRole } from '../../users/entities/user.entity.js';
import { ConnectionManager } from '../../chat/services/connection-manager.service.js';
import type { AssignmentNotificationEvent } from '../dto/analysis.dto.js';

/** Queue nomi */
export const ANALYSIS_QUEUE_NAME = 'analysis-distribution';

/** Job data tipi */
export interface AnalysisDistributionJobData {
  assignmentId: string;
  sessionId: string;
  roomId: string;
  assignedTo: string;
  classification: string;
  confidence: number;
  aiReason: string | null;
}

@Processor(ANALYSIS_QUEUE_NAME, {
  concurrency: 3,
  limiter: { max: 50, duration: 1_000 },
})
export class AnalysisDistributionProcessor extends WorkerHost {
  private readonly logger = new Logger(AnalysisDistributionProcessor.name);

  constructor(
    @InjectRepository(AnalysisAssignment)
    private readonly assignmentRepository: Repository<AnalysisAssignment>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @Inject(forwardRef(() => ConnectionManager))
    private readonly connectionManager: ConnectionManager,
  ) {
    super();
  }

  async process(job: Job<AnalysisDistributionJobData>): Promise<void> {
    const { name, data } = job;

    if (name === 'distribute') {
      await this.handleDistribute(data);
    } else if (name === 'redistribute') {
      await this.handleRedistribute(data);
    }
  }

  /**
   * Yangi assignment'ni admin'ga yetkazish.
   * Admin online bo'lsa → WebSocket notification.
   * Admin offline bo'lsa → throw Error (BullMQ retry qiladi).
   */
  private async handleDistribute(data: AnalysisDistributionJobData): Promise<void> {
    const { assignmentId, assignedTo, sessionId, roomId, classification, confidence, aiReason } = data;

    // Admin online'mi tekshirish
    if (!this.connectionManager.isOnline(assignedTo)) {
      // Admin offline — assignment'ni RETURNED holatiga o'tkazish
      await this.assignmentRepository.update(assignmentId, {
        status: AssignmentStatus.RETURNED,
      });

      this.logger.warn(
        `⚠️ Admin offline — assignment qaytarildi: ${assignmentId.slice(0, 8)}... ` +
        `admin=${assignedTo.slice(0, 8)}...`,
      );

      // Re-assign qilish uchun redistribution jarayonini boshlash
      await this.reassignToOnlineAdmin(assignmentId, sessionId);
      return;
    }

    // Admin'ga WebSocket notification yuborish
    const notification: AssignmentNotificationEvent = {
      assignmentId,
      sessionId,
      roomId,
      classification,
      confidence,
      aiReason,
    };

    this.connectionManager.sendToUser(assignedTo, 'analysis_assignment', notification);

    this.logger.debug(
      `📨 Assignment yetkazildi: ${assignmentId.slice(0, 8)}... → admin=${assignedTo.slice(0, 8)}...`,
    );
  }

  /**
   * Qaytarilgan assignment'ni boshqa online admin'ga tayinlash.
   * Fair redistribution — eng kam assignment'ga ega admin'ga.
   */
  private async handleRedistribute(data: AnalysisDistributionJobData): Promise<void> {
    await this.reassignToOnlineAdmin(data.assignmentId, data.sessionId);
  }

  /**
   * Assignment'ni online admin'ga qayta tayinlash.
   * Modulo distribution: global assignment index % online_admins_count
   */
  private async reassignToOnlineAdmin(
    assignmentId: string,
    sessionId: string,
  ): Promise<void> {
    // Barcha adminlarni olish
    const admins = await this.userRepository.find({
      where: { role: In([UserRole.ADMIN, UserRole.SUPERADMIN]), isActive: true },
      select: ['id'],
    });

    // Online adminlarni filtrlash
    const onlineAdmins = admins.filter(a => this.connectionManager.isOnline(a.id));

    if (onlineAdmins.length === 0) {
      this.logger.warn(
        `⚠️ Online admin topilmadi — assignment queue'da qoldi: ${assignmentId.slice(0, 8)}...`,
      );
      // BullMQ retry qiladi — backoff bilan
      throw new Error('Online admin topilmadi — retry kerak');
    }

    // Modulo distribution — assignment'ning sessiya ichidagi o'rniga asoslanib
    // Eng kam assignment'ga ega admin'ni topish (fair share)
    const adminLoads = new Map<string, number>();
    for (const admin of onlineAdmins) {
      adminLoads.set(admin.id, 0);
    }

    const existingAssignments = await this.assignmentRepository.find({
      where: {
        sessionId,
        status: In([AssignmentStatus.QUEUED, AssignmentStatus.IN_REVIEW]),
      },
      select: ['assignedTo'],
    });

    for (const existing of existingAssignments) {
      if (adminLoads.has(existing.assignedTo)) {
        adminLoads.set(
          existing.assignedTo,
          (adminLoads.get(existing.assignedTo) || 0) + 1,
        );
      }
    }

    // Eng kam yukli admin'ga tayinlash (modulo balansdan keyin)
    let minLoad = Infinity;
    let targetAdminId = onlineAdmins[0].id;

    for (const [adminId, load] of adminLoads) {
      if (load < minLoad) {
        minLoad = load;
        targetAdminId = adminId;
      }
    }

    // Assignment yangilash
    const assignment = await this.assignmentRepository.findOne({
      where: { id: assignmentId },
    });

    if (!assignment) return;

    assignment.assignedTo = targetAdminId;
    assignment.status = AssignmentStatus.QUEUED;
    await this.assignmentRepository.save(assignment);

    // WebSocket notification
    const notification: AssignmentNotificationEvent = {
      assignmentId: assignment.id,
      sessionId: assignment.sessionId,
      roomId: assignment.roomId,
      classification: assignment.classification,
      confidence: assignment.confidence,
      aiReason: assignment.aiReason,
    };

    this.connectionManager.sendToUser(targetAdminId, 'analysis_assignment', notification);

    this.logger.log(
      `🔄 Assignment qayta tayinlandi: ${assignmentId.slice(0, 8)}... → admin=${targetAdminId.slice(0, 8)}...`,
    );
  }
}
