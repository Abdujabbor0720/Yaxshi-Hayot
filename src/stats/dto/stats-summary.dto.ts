/**
 * ============================================================================
 * STATS DTO — Nozik ma'lumotlarni yashirish
 * ============================================================================
 *
 * Statistika javobini formatlash va nozik ma'lumotlarni yashirish.
 * Swagger documentation uchun to'liq schema.
 */

import { ApiProperty } from '@nestjs/swagger';

class UserStatsDto {
  @ApiProperty({ example: 15420, description: 'Umumiy faol foydalanuvchilar' })
  total: number;

  @ApiProperty({ example: 342, description: 'Hozirda online (WebSocket)' })
  online: number;

  @ApiProperty({
    example: 28,
    description: "Bugungi yangi ro'yxatdan o'tganlar",
  })
  todayNew: number;

  @ApiProperty({
    example: 2.2,
    description: 'Online foiz (online/total * 100)',
  })
  activePercent: number;
}

class ChatStatsDto {
  @ApiProperty({ example: 4521, description: 'Bugungi yuborilgan xabarlar' })
  todayMessages: number;

  @ApiProperty({
    example: 12,
    description: 'AI tomonidan flag qilingan xabarlar',
  })
  todayFlagged: number;

  @ApiProperty({
    example: 3,
    description: "Admin ko'rib chiqishini kutayotgan xabarlar",
  })
  pendingModeration: number;

  @ApiProperty({ example: 89, description: 'Umumiy chat xonalar soni' })
  totalRooms: number;
}

class BookingStatsDto {
  @ApiProperty({ example: 67, description: 'Bugungi jami bronlar' })
  todayTotal: number;

  @ApiProperty({ example: 15, description: 'Tasdiqlash kutayotgan bronlar' })
  pendingCount: number;

  @ApiProperty({ example: 4, description: 'Bugun rad etilgan bronlar' })
  rejectedToday: number;

  @ApiProperty({ example: 48, description: 'Bugun tasdiqlangan bronlar' })
  acceptedToday: number;
}

class StadiumStatsDto {
  @ApiProperty({ example: 250, description: 'Umumiy stadionlar' })
  total: number;

  @ApiProperty({ example: 230, description: 'Faol stadionlar' })
  activeCount: number;
}

class SystemHealthDto {
  @ApiProperty({ example: 23.5, description: 'CPU yuklanish foizi' })
  cpuLoadPercent: number;

  @ApiProperty({ example: 67.2, description: 'RAM ishlatilgan foizi' })
  memoryUsedPercent: number;

  @ApiProperty({ example: 1024, description: 'RAM ishlatilgan (MB)' })
  memoryUsedMb: number;

  @ApiProperty({ example: 16384, description: 'Jami RAM (MB)' })
  memoryTotalMb: number;

  @ApiProperty({ example: 2, description: 'Event loop kechikish (ms)' })
  eventLoopLagMs: number;

  @ApiProperty({ example: 86400, description: 'Server ishlash vaqti (soniya)' })
  uptimeSeconds: number;

  @ApiProperty({ example: 'v20.11.0', description: 'Node.js versiyasi' })
  nodeVersion: string;
}

class ViolationTypeDto {
  @ApiProperty({ example: 'profanity', description: 'Buzilish kategoriyasi' })
  category: string;

  @ApiProperty({ example: 45, description: 'Ushbu kategoriya soni' })
  count: number;
}

class AiModerationDto {
  @ApiProperty({
    type: [ViolationTypeDto],
    description: "Eng ko'p aniqlangan qoidabuzarlik turlari (top 5)",
  })
  topViolationTypes: ViolationTypeDto[];

  @ApiProperty({ example: 1250, description: 'Jami AI tekshiruvlar' })
  totalChecks: number;

  @ApiProperty({ example: 34, description: 'Bugungi AI tekshiruvlar' })
  todayChecks: number;

  @ApiProperty({
    example: 0.82,
    description: "O'rtacha ishonch darajasi (0-1)",
  })
  averageConfidence: number;
}

export class StatsSummaryDto {
  @ApiProperty({ type: UserStatsDto })
  users: UserStatsDto;

  @ApiProperty({ type: ChatStatsDto })
  chat: ChatStatsDto;

  @ApiProperty({ type: BookingStatsDto })
  bookings: BookingStatsDto;

  @ApiProperty({ type: StadiumStatsDto })
  stadiums: StadiumStatsDto;

  @ApiProperty({ type: SystemHealthDto })
  system: SystemHealthDto;

  @ApiProperty({ type: AiModerationDto })
  aiModeration: AiModerationDto;

  @ApiProperty({
    example: '2026-02-25T12:00:00.000Z',
    description: 'Statistika yaratilgan vaqt',
  })
  generatedAt: string;
}
