/**
 * ============================================================================
 * INVOICES CONTROLLER — To'lov API (Foydalanuvchi uchun)
 * ============================================================================
 *
 * Endpointlar:
 * - POST /invoices/booking   → Bron uchun to'lov yaratish
 * - GET  /invoices           → To'lov tarixi
 * - GET  /invoices/:id       → Bitta to'lov ma'lumoti
 *
 * MUHIM: Webhook endpointlar bu yerda EMAS!
 * Telegram webhook → TelegramWebhookController (alohida)
 */

import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  Query,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { InvoicesService } from './invoices.service.js';
import { CreateInvoiceDto } from '../telegram/dto/index.js';
import { Auth, CurrentUser } from '../common/decorators/index.js';
import { User } from '../users/entities/user.entity.js';

@ApiTags("Invoices - To'lovlar")
@ApiBearerAuth('access-token')
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  // ================================================================
  // INVOICE YARATISH
  // ================================================================

  @Post('booking')
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: "Bron uchun to'lov yaratish",
    description:
      "Telegram Stars orqali to'lov uchun invoice link yaratadi. " +
      "Foydalanuvchi bu link orqali to'lovni amalga oshiradi. " +
      "To'lov muvaffaqiyatli bo'lganda bron avtomatik tasdiqlanadi.",
  })
  @ApiResponse({
    status: 201,
    description: 'Invoice yaratildi',
    schema: {
      example: {
        invoice: {
          id: 'uuid',
          payload: 'booking_uuid_1709641200000',
          currency: 'XTR',
          totalAmount: '150',
          title: '⚽ Navruz Stadium',
          status: 'sent',
          bookingId: 'uuid',
        },
        invoiceLink: 'https://t.me/$invoice_link...',
      },
    },
  })
  @ApiResponse({ status: 404, description: 'Bron topilmadi' })
  @ApiResponse({ status: 400, description: 'Bron PENDING holatda emas' })
  async createInvoiceForBooking(
    @CurrentUser() user: User,
    @Body() dto: CreateInvoiceDto,
  ) {
    return this.invoicesService.createForBooking(user.id, dto.bookingId);
  }

  // ================================================================
  // TO'LOV TARIXI
  // ================================================================

  @Get()
  @Auth()
  @ApiOperation({
    summary: "To'lov tarixini olish",
    description: "Joriy foydalanuvchining barcha to'lovlari",
  })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: "To'lov tarixi" })
  async getUserInvoices(
    @CurrentUser() user: User,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.invoicesService.getUserInvoices(user.id, page, limit);
  }

  // ================================================================
  // BITTA TO'LOV
  // ================================================================

  @Get(':id')
  @Auth()
  @ApiOperation({ summary: "Bitta to'lov ma'lumotlari" })
  @ApiResponse({ status: 200, description: "Invoice ma'lumotlari" })
  @ApiResponse({ status: 404, description: "To'lov topilmadi" })
  async getInvoice(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.invoicesService.getInvoiceById(id, user.id);
  }
}
