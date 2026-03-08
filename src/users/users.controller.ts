import { Controller, Get, Patch, Body, Param } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBody,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { UsersService } from './users.service.js';
import { Auth, VerifiedAuth, CurrentUser } from '../common/decorators/index.js';
import { UpdateProfileDto, UpdateUsernameDto } from './dto/index.js';
import { User } from './entities/user.entity.js';

@ApiTags('Users - Foydalanuvchilar')
@ApiBearerAuth('access-token')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @Auth()
  @ApiOperation({
    summary: 'Joriy foydalanuvchi profilini olish',
    description:
      "Autentifikatsiya qilingan foydalanuvchining to'liq profil ma'lumotlarini qaytaradi",
  })
  @ApiResponse({
    status: 200,
    description: 'Profil muvaffaqiyatli qaytarildi',
    schema: {
      example: {
        id: 'uuid',
        firstName: 'Ali',
        lastName: 'Valiyev',
        username: 'ali_valiyev',
        email: 'ali@example.com',
        phone: '+998901234567',
        role: 'user',
        createdAt: '2026-01-01T00:00:00.000Z',
        stadiums: [],
      },
    },
  })
  async getMyProfile(@CurrentUser() user: User) {
    return this.usersService.getProfile(user.id);
  }

  @Patch('me')
  @VerifiedAuth()
  @ApiOperation({
    summary: 'Profilni yangilash',
    description: "Ism, familiya yoki telefon raqamini o'zgartirish",
  })
  @ApiBody({ type: UpdateProfileDto })
  @ApiResponse({
    status: 200,
    description: 'Profil muvaffaqiyatli yangilandi',
  })
  async updateProfile(
    @CurrentUser() user: User,
    @Body() updateProfileDto: UpdateProfileDto,
  ) {
    return this.usersService.updateProfile(user.id, updateProfileDto);
  }

  @Patch('me/username')
  @VerifiedAuth()
  @ApiOperation({
    summary: "Username o'zgartirish (Telegram uslubi)",
    description:
      "Username 5-32 belgi, kichik harf, raqam va pastki chiziq. Ketma-ket pastki chiziq bo'lmasligi kerak.",
  })
  @ApiBody({ type: UpdateUsernameDto })
  @ApiResponse({
    status: 200,
    description: 'Username muvaffaqiyatli yangilandi',
    schema: {
      example: {
        username: 'ali_valiyev',
        message: 'Username updated successfully',
      },
    },
  })
  @ApiResponse({ status: 409, description: 'Username allaqachon band' })
  async updateUsername(
    @CurrentUser() user: User,
    @Body() updateUsernameDto: UpdateUsernameDto,
  ) {
    return this.usersService.updateUsername(user.id, updateUsernameDto);
  }

  @Get('check-username/:username')
  @ApiOperation({
    summary: 'Username mavjudligini tekshirish',
    description: "Username band yoki yo'qligini tekshirish",
  })
  @ApiParam({
    name: 'username',
    example: 'ali_valiyev',
    description: 'Tekshiriladigan username',
  })
  @ApiResponse({
    status: 200,
    description: 'Tekshiruv natijasi',
    schema: { example: { available: true, message: 'Username is available' } },
  })
  async checkUsername(@Param('username') username: string) {
    return this.usersService.checkUsernameAvailability(username);
  }

  @Get('profile/:username')
  @ApiOperation({
    summary: "Ommaviy profilni ko'rish",
    description:
      "Username bo'yicha foydalanuvchining ommaviy profilini ko'rish",
  })
  @ApiParam({
    name: 'username',
    example: 'ali_valiyev',
    description: 'Foydalanuvchi username',
  })
  @ApiResponse({
    status: 200,
    description: 'Ommaviy profil',
    schema: {
      example: {
        id: 'uuid',
        firstName: 'Ali',
        lastName: 'Valiyev',
        username: 'ali_valiyev',
        createdAt: '2026-01-01T00:00:00.000Z',
        stadiums: [],
      },
    },
  })
  @ApiResponse({ status: 404, description: 'Foydalanuvchi topilmadi' })
  async getPublicProfile(@Param('username') username: string) {
    return this.usersService.getPublicProfile(username);
  }
}
