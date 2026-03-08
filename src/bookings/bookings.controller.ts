/**
 * ============================================================================
 * BOOKINGS CONTROLLER — Race Condition-Proof Bron Endpointlari
 * ============================================================================
 *
 * Endpointlar:
 *
 * ┌───────────────────────────────────────────────────────────────────────────┐
 * │  TIME SLOTS:                                                             │
 * │  POST   /stadiums/:stadiumId/time-slots     — Vaqt oynalari yaratish     │
 * │  GET    /stadiums/:stadiumId/time-slots     — Vaqt oynalarini ko'rish    │
 * │  DELETE /time-slots/:id                     — Vaqt oynasi o'chirish      │
 * │  PATCH  /time-slots/:id/status              — Holat o'zgartirish         │
 * │                                                                          │
 * │  BOOKINGS:                                                               │
 * │  POST   /bookings                   — Bron yaratish (PENDING)            │
 * │  PATCH  /bookings/:id/accept        — Bronni tasdiqlash (ACCEPTED)       │
 * │  PATCH  /bookings/:id/reject        — Bronni rad etish (REJECTED)        │
 * │  PATCH  /bookings/:id/cancel        — Bronni bekor qilish (CANCELLED)    │
 * │  GET    /bookings/my                — Mening bronlarim                   │
 * │  GET    /stadiums/:stadiumId/bookings — Stadion bronlari (egasi)         │
 * └───────────────────────────────────────────────────────────────────────────┘
 */

import {
  Controller,
  Get,
  Post,
  Delete,
  Patch,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiQuery,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { BookingsService } from './bookings.service.js';
import {
  CreateTimeSlotsDto,
  CreateBookingDto,
  TimeSlotQueryDto,
  AcceptBookingDto,
  RejectBookingDto,
} from './dto/index.js';
import { VerifiedAuth, CurrentUser } from '../common/decorators/index.js';
import { User, UserRole } from '../users/entities/user.entity.js';
import { TimeSlotStatus } from './entities/time-slot.entity.js';
import { BookingStatus } from './entities/booking.entity.js';

@ApiTags('Bookings & Time Slots - Bron va Vaqt')
@ApiBearerAuth('access-token')
@Controller()
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  // ==================== TIME SLOTS ====================

  @Post('stadiums/:stadiumId/time-slots')
  @VerifiedAuth()
  @ApiOperation({
    summary: 'Stadion uchun vaqt oynalari yaratish (faqat egasi)',
    description:
      'Stadion egasi belgilangan sana uchun vaqt oynalarini yaratadi',
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({ status: 201, description: 'Vaqt oynalari yaratildi' })
  async createTimeSlots(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @CurrentUser() user: User,
    @Body() createTimeSlotsDto: CreateTimeSlotsDto,
  ) {
    return this.bookingsService.createTimeSlots(
      stadiumId,
      user.id,
      createTimeSlotsDto,
    );
  }

  @Get('stadiums/:stadiumId/time-slots')
  @ApiOperation({
    summary: "Stadion vaqt oynalarini ko'rish",
    description:
      "Real-time mavjud vaqt oynalari. Sana va holat bo'yicha filter.",
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiResponse({ status: 200, description: "Vaqt oynalari ro'yxati" })
  async getTimeSlots(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @Query() query: TimeSlotQueryDto,
  ) {
    return this.bookingsService.getTimeSlots(stadiumId, query);
  }

  @Delete('time-slots/:id')
  @VerifiedAuth()
  @ApiOperation({
    summary: "Vaqt oynasini o'chirish (faqat egasi, band bo'lmagan)",
  })
  @ApiParam({ name: 'id', description: 'Vaqt oynasi UUID' })
  @ApiResponse({ status: 200, description: "Vaqt oynasi o'chirildi" })
  async deleteTimeSlot(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ) {
    return this.bookingsService.deleteTimeSlot(id, user.id);
  }

  @Patch('time-slots/:id/status')
  @VerifiedAuth()
  @ApiOperation({
    summary: "Vaqt oynasi holatini o'zgartirish (faqat egasi)",
  })
  @ApiParam({ name: 'id', description: 'Vaqt oynasi UUID' })
  @ApiQuery({
    name: 'status',
    enum: TimeSlotStatus,
    description: 'Yangi holat (available, hold, booked)',
  })
  @ApiResponse({ status: 200, description: 'Holat yangilandi' })
  async updateTimeSlotStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Query('status') status: TimeSlotStatus,
  ) {
    return this.bookingsService.updateTimeSlotStatus(id, user.id, status);
  }

  // ==================== BOOKINGS ====================

  @Post('bookings')
  @VerifiedAuth()
  @ApiOperation({
    summary: 'Vaqt oynasini bron qilish (Race Condition Protected)',
    description:
      "Mavjud bo'sh vaqt oynasini bron qilish. " +
      'PENDING holatida yaratiladi, stadion egasi tasdiqlashi kerak. ' +
      'Ikki qatlamli himoya: SELECT FOR UPDATE + @VersionColumn.',
  })
  @ApiResponse({ status: 201, description: 'Bron yaratildi (PENDING)' })
  @ApiResponse({
    status: 409,
    description: 'Vaqt oynasi allaqachon band / Race condition',
  })
  async createBooking(
    @CurrentUser() user: User,
    @Body() createBookingDto: CreateBookingDto,
  ) {
    return this.bookingsService.createBooking(user.id, createBookingDto);
  }

  @Patch('bookings/:id/accept')
  @VerifiedAuth()
  @ApiOperation({
    summary: 'Bronni tasdiqlash (stadion egasi yoki admin)',
    description:
      'PENDING → ACCEPTED. TimeSlot HOLD → BOOKED. ' +
      'Faqat stadion egasi yoki admin tasdiqlashi mumkin.',
  })
  @ApiParam({ name: 'id', description: 'Bron UUID' })
  @ApiResponse({ status: 200, description: 'Bron tasdiqlandi (ACCEPTED)' })
  @ApiResponse({
    status: 400,
    description: 'Faqat PENDING bronni tasdiqlash mumkin',
  })
  @ApiResponse({ status: 403, description: "Ruxsat yo'q" })
  async acceptBooking(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Body() dto: AcceptBookingDto,
  ) {
    const isAdmin =
      user.role === UserRole.ADMIN || user.role === UserRole.SUPERADMIN;
    return this.bookingsService.acceptBooking(id, user.id, isAdmin, dto.reason);
  }

  @Patch('bookings/:id/reject')
  @VerifiedAuth()
  @ApiOperation({
    summary: 'Bronni rad etish (stadion egasi yoki admin)',
    description:
      'PENDING → REJECTED. TimeSlot HOLD → AVAILABLE. ' +
      'Sabab (reason) majburiy.',
  })
  @ApiParam({ name: 'id', description: 'Bron UUID' })
  @ApiResponse({ status: 200, description: 'Bron rad etildi (REJECTED)' })
  @ApiResponse({
    status: 400,
    description: 'Faqat PENDING bronni rad etish mumkin',
  })
  @ApiResponse({ status: 403, description: "Ruxsat yo'q" })
  async rejectBooking(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Body() dto: RejectBookingDto,
  ) {
    const isAdmin =
      user.role === UserRole.ADMIN || user.role === UserRole.SUPERADMIN;
    return this.bookingsService.rejectBooking(id, user.id, isAdmin, dto.reason);
  }

  @Patch('bookings/:id/cancel')
  @VerifiedAuth()
  @ApiOperation({
    summary: 'Bronni bekor qilish',
    description:
      'PENDING yoki ACCEPTED → CANCELLED. ' +
      'Bron egasi, stadion egasi yoki admin bekor qilishi mumkin.',
  })
  @ApiParam({ name: 'id', description: 'Bron UUID' })
  @ApiResponse({ status: 200, description: 'Bron bekor qilindi' })
  @ApiResponse({ status: 400, description: "Bu bronni bekor qilib bo'lmaydi" })
  async cancelBooking(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ) {
    const isAdmin =
      user.role === UserRole.ADMIN || user.role === UserRole.SUPERADMIN;
    return this.bookingsService.cancelBooking(id, user.id, isAdmin);
  }

  @Get('bookings/my')
  @VerifiedAuth()
  @ApiOperation({
    summary: 'Mening bronlarim',
    description: "Joriy foydalanuvchining barcha bronlari ro'yxati",
  })
  @ApiResponse({ status: 200, description: "Bronlar ro'yxati" })
  async getMyBookings(
    @CurrentUser() user: User,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.bookingsService.getUserBookings(
      user.id,
      page || 1,
      limit || 20,
    );
  }

  @Get('stadiums/:stadiumId/bookings')
  @VerifiedAuth()
  @ApiOperation({
    summary: "Stadion bronlarini ko'rish (faqat egasi)",
    description:
      "Stadion egasi o'z stadioni uchun tushgan bronlarni ko'rish. " +
      "Status bo'yicha filtrlash mumkin.",
  })
  @ApiParam({ name: 'stadiumId', description: 'Stadion UUID' })
  @ApiQuery({
    name: 'status',
    enum: BookingStatus,
    required: false,
    description: "Holat bo'yicha filter (pending, accepted, rejected...)",
  })
  @ApiResponse({ status: 200, description: "Stadion bronlari ro'yxati" })
  @ApiResponse({
    status: 403,
    description: "Faqat stadion egasi ko'rishi mumkin",
  })
  async getStadiumBookings(
    @Param('stadiumId', ParseUUIDPipe) stadiumId: string,
    @CurrentUser() user: User,
    @Query('status') status?: BookingStatus,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.bookingsService.getStadiumBookings(
      stadiumId,
      user.id,
      status,
      page || 1,
      limit || 20,
    );
  }
}
