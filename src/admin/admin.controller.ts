import {
  Controller,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { AdminService } from './admin.service.js';
import { AdminUserQueryDto, ChangeRoleDto } from './dto/index.js';
import { Auth, CurrentUser, Roles } from '../common/decorators/index.js';
import { RolesGuard } from '../common/guards/index.js';
import { User, UserRole } from '../users/entities/user.entity.js';

/**
 * Admin kontrolleri.
 * Barcha endpointlar admin yoki superadmin rolini talab qiladi.
 */
@ApiTags('Admin - Boshqaruv paneli')
@ApiBearerAuth('access-token')
@Controller('admin')
@Auth()
@UseGuards(RolesGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  // ==================== STATISTIKA ====================

  @Get('statistics')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Umumiy statistikani olish',
    description:
      'Bugungi, oylik, yillik statistikalar: foydalanuvchilar, stadionlar, bronlar',
  })
  @ApiResponse({
    status: 200,
    description: "Statistika ma'lumotlari",
    schema: {
      example: {
        umumiy: {
          foydalanuvchilar: 1250,
          stadionlar: 85,
          bronlar: 4500,
          izohlar: 2300,
        },
        bugungi: { yangiFoydalanuvchilar: 15, yangiBronlar: 42 },
        oylik: { yangiFoydalanuvchilar: 320, yangiBronlar: 1200 },
        yillik: { yangiFoydalanuvchilar: 1250, yangiBronlar: 4500 },
      },
    },
  })
  async getStatistics() {
    return this.adminService.getStatistics();
  }

  // ==================== FOYDALANUVCHILAR ====================

  @Get('users')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: "Barcha foydalanuvchilar ro'yxati",
    description: "Rol, faollik holati va qidiruv bo'yicha filterlash mumkin",
  })
  @ApiResponse({
    status: 200,
    description: "Foydalanuvchilar ro'yxati (sahifalangan)",
  })
  async getUsers(@Query() query: AdminUserQueryDto) {
    return this.adminService.getUsers(query);
  }

  @Get('users/:id')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: "Bitta foydalanuvchi ma'lumotlari",
    description: "Foydalanuvchi haqida batafsil ma'lumot va statistika",
  })
  @ApiParam({ name: 'id', description: 'Foydalanuvchi UUID' })
  @ApiResponse({ status: 200, description: "Foydalanuvchi ma'lumotlari" })
  @ApiResponse({ status: 404, description: 'Foydalanuvchi topilmadi' })
  async getUserById(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.getUserById(id);
  }

  @Patch('users/:id/role')
  @Roles(UserRole.SUPERADMIN)
  @ApiOperation({
    summary: "Foydalanuvchi rolini o'zgartirish (faqat superadmin)",
    description:
      'Foydalanuvchiga admin yoki oddiy foydalanuvchi rolini berish. Superadmin rolini berish mumkin emas.',
  })
  @ApiParam({ name: 'id', description: 'Foydalanuvchi UUID' })
  @ApiResponse({
    status: 200,
    description: "Rol muvaffaqiyatli o'zgartirildi",
    schema: {
      example: {
        message: "Foydalanuvchi roli muvaffaqiyatli o'zgartirildi: admin",
        user: { id: 'uuid', email: 'ali@example.com', role: 'admin' },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Ruxsat berilmadi' })
  async changeUserRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() changeRoleDto: ChangeRoleDto,
    @CurrentUser() currentUser: User,
  ) {
    return this.adminService.changeUserRole(id, changeRoleDto, currentUser);
  }

  @Patch('users/:id/toggle-status')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Foydalanuvchini bloklash/faollashtirish',
    description:
      'Foydalanuvchini bloklash yoki qaytadan faollashtirish. Admin faqat oddiy foydalanuvchini bloklashi mumkin.',
  })
  @ApiParam({ name: 'id', description: 'Foydalanuvchi UUID' })
  @ApiResponse({
    status: 200,
    description: "Holat o'zgartirildi",
    schema: {
      example: { message: 'Foydalanuvchi bloklandi', isActive: false },
    },
  })
  async toggleUserStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: User,
  ) {
    return this.adminService.toggleUserStatus(id, currentUser);
  }

  @Delete('users/:id')
  @Roles(UserRole.SUPERADMIN)
  @ApiOperation({
    summary: "Foydalanuvchini o'chirish (faqat superadmin)",
    description:
      "Foydalanuvchini tizimdan butunlay o'chirish. Superadminni o'chirib bo'lmaydi.",
  })
  @ApiParam({ name: 'id', description: 'Foydalanuvchi UUID' })
  @ApiResponse({ status: 200, description: "Foydalanuvchi o'chirildi" })
  @ApiResponse({ status: 403, description: 'Ruxsat berilmadi' })
  async deleteUser(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: User,
  ) {
    return this.adminService.deleteUser(id, currentUser);
  }

  // ==================== STADIONLAR ====================

  @Get('stadiums')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: "Barcha stadionlar ro'yxati (admin)",
    description: 'Egasi bilan birga barcha stadionlar',
  })
  @ApiResponse({ status: 200, description: "Stadionlar ro'yxati" })
  async getAllStadiums(
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.adminService.getAllStadiums(page || 1, limit || 20);
  }

  @Delete('stadiums/:id')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: "Stadionni o'chirish (admin)",
    description: 'Stadionni nofaol qilish',
  })
  @ApiParam({ name: 'id', description: 'Stadion UUID' })
  @ApiResponse({ status: 200, description: "Stadion o'chirildi" })
  async deleteStadium(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: User,
  ) {
    return this.adminService.deleteStadium(id, currentUser);
  }

  // ==================== IZOHLAR ====================

  @Delete('comments/:id')
  @Roles(UserRole.SUPERADMIN, UserRole.ADMIN)
  @ApiOperation({
    summary: "Izohni o'chirish (admin)",
    description: "Har qanday izohni o'chirish",
  })
  @ApiParam({ name: 'id', description: 'Izoh UUID' })
  @ApiResponse({ status: 200, description: "Izoh o'chirildi" })
  async deleteComment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: User,
  ) {
    return this.adminService.deleteComment(id, currentUser);
  }
}
