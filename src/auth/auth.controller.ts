import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiBearerAuth,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthService } from './auth.service.js';
import {
  RegisterDto,
  LoginDto,
  RefreshTokenDto,
  SendOtpDto,
  VerifyEmailDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  GoogleAuthDto,
  AppleAuthDto,
} from './dto/index.js';
import { Auth } from '../common/decorators/index.js';
import { CurrentUser } from '../common/decorators/index.js';
import { User } from '../users/entities/user.entity.js';

@ApiTags('Auth - Autentifikatsiya')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @ApiOperation({
    summary: 'Yangi foydalanuvchi ro\'yxatdan o\'tkazish',
    description: 'Ism, familiya, email va parol bilan yangi hisob yaratadi. Parol kamida 8 ta belgidan iborat bo\'lishi va katta harf, kichik harf, raqam va maxsus belgi o\'z ichiga olishi kerak.',
  })
  @ApiBody({ type: RegisterDto })
  @ApiResponse({
    status: 201,
    description: 'Foydalanuvchi muvaffaqiyatli ro\'yxatdan o\'tdi',
    schema: {
      example: {
        user: {
          id: 'uuid',
          firstName: 'Ali',
          lastName: 'Valiyev',
          username: null,
          email: 'ali@example.com',
          phone: null,
          role: 'user',
          isEmailVerified: false,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        accessToken: 'eyJhbGciOiJIUzI1NiIs...',
        refreshToken: 'eyJhbGciOiJIUzI1NiIs...',
        accessTokenExpiresIn: '1d',
        refreshTokenExpiresIn: '20d',
      },
    },
  })
  @ApiResponse({ status: 409, description: 'Bu email bilan foydalanuvchi allaqachon mavjud' })
  async register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Tizimga kirish',
    description: 'Email va parol bilan tizimga kirish. Access va refresh tokenlar qaytariladi.',
  })
  @ApiBody({ type: LoginDto })
  @ApiResponse({
    status: 200,
    description: 'Muvaffaqiyatli tizimga kirildi',
    schema: {
      example: {
        user: {
          id: 'uuid',
          firstName: 'Ali',
          lastName: 'Valiyev',
          username: 'ali_valiyev',
          email: 'ali@example.com',
          phone: '+998901234567',
          role: 'user',
          isEmailVerified: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        accessToken: 'eyJhbGciOiJIUzI1NiIs...',
        refreshToken: 'eyJhbGciOiJIUzI1NiIs...',
        accessTokenExpiresIn: '1d',
        refreshTokenExpiresIn: '20d',
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Email yoki parol noto\'g\'ri' })
  async login(@Body() loginDto: LoginDto, @Req() req: Request) {
    const userAgent = req.headers['user-agent'];
    const ipAddress =
      (req.headers['x-forwarded-for'] as string) || req.ip;
    return this.authService.login(loginDto, userAgent, ipAddress);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Access tokenni yangilash',
    description: 'Refresh token orqali yangi access va refresh tokenlar olish',
  })
  @ApiBody({ type: RefreshTokenDto })
  @ApiResponse({ status: 200, description: 'Tokenlar muvaffaqiyatli yangilandi' })
  @ApiResponse({ status: 401, description: 'Refresh token yaroqsiz' })
  async refresh(@Body() refreshTokenDto: RefreshTokenDto) {
    return this.authService.refreshTokens(refreshTokenDto);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Tizimdan chiqish',
    description: 'Refresh tokenni bekor qilish orqali tizimdan chiqish',
  })
  @ApiBody({ type: RefreshTokenDto })
  @ApiResponse({ status: 200, description: 'Muvaffaqiyatli chiqdingiz' })
  async logout(@Body() refreshTokenDto: RefreshTokenDto) {
    return this.authService.logout(refreshTokenDto.refreshToken);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  @Auth()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Barcha qurilmalardan chiqish',
    description: 'Barcha refresh tokenlarni bekor qilish',
  })
  @ApiResponse({ status: 200, description: 'Barcha qurilmalardan chiqdingiz' })
  @ApiResponse({ status: 401, description: 'Avtorizatsiya xatosi' })
  async logoutAll(@CurrentUser() user: User) {
    return this.authService.logoutAll(user.id);
  }

  // ==================== OAUTH2 — GOOGLE ====================

  @Post('google')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Google OAuth2 orqali autentifikatsiya',
    description:
      'Frontend Google Sign-In SDK dan olingan id_token yuboring. ' +
      'Backend Google\'da verifikatsiya qiladi, foydalanuvchini ' +
      'PostgreSQL UPSERT (ON CONFLICT email DO UPDATE) orqali yaratadi/yangilaydi. ' +
      'JWT access + refresh tokenlar qaytariladi.',
  })
  @ApiBody({ type: GoogleAuthDto })
  @ApiResponse({
    status: 200,
    description: 'Google OAuth muvaffaqiyatli',
    schema: {
      example: {
        user: {
          id: 'uuid',
          firstName: 'Ali',
          lastName: 'Valiyev',
          email: 'ali@gmail.com',
          provider: 'google',
          avatarUrl: 'https://lh3.googleusercontent.com/...',
          role: 'user',
          isEmailVerified: true,
        },
        accessToken: 'eyJhbGciOiJIUzI1NiIs...',
        refreshToken: 'eyJhbGciOiJIUzI1NiIs...',
        isNewUser: true,
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Google id_token yaroqsiz yoki muddati tugagan' })
  async googleAuth(@Body() dto: GoogleAuthDto, @Req() req: Request) {
    const userAgent = req.headers['user-agent'];
    const ipAddress = (req.headers['x-forwarded-for'] as string) || req.ip;
    return this.authService.googleAuth(dto.idToken, userAgent, ipAddress);
  }

  // ==================== OAUTH2 — APPLE ====================

  @Post('apple')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Apple Sign In orqali autentifikatsiya (ES256)',
    description:
      'Frontend Apple Sign In SDK dan olingan identity_token (ES256 JWT) yuboring. ' +
      'Backend Apple JWKS (https://appleid.apple.com/auth/keys) dan public key oladi va ' +
      'ES256 imzoni tekshiradi. Key rotation avtomatik boshqariladi (jwks-rsa). ' +
      'firstName va lastName FAQAT birinchi autentifikatsiyada Apple tomonidan beriladi — ' +
      'client bu ma\'lumotlarni saqlab, keyingi so\'rovlarda yuborishi kerak.',
  })
  @ApiBody({ type: AppleAuthDto })
  @ApiResponse({
    status: 200,
    description: 'Apple OAuth muvaffaqiyatli',
    schema: {
      example: {
        user: {
          id: 'uuid',
          firstName: 'Ali',
          lastName: 'Valiyev',
          email: 'user@privaterelay.appleid.com',
          provider: 'apple',
          avatarUrl: null,
          role: 'user',
          isEmailVerified: true,
        },
        accessToken: 'eyJhbGciOiJIUzI1NiIs...',
        refreshToken: 'eyJhbGciOiJIUzI1NiIs...',
        isNewUser: false,
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Apple identity_token yaroqsiz, muddati tugagan yoki ES256 imzo noto\'g\'ri' })
  async appleAuth(@Body() dto: AppleAuthDto, @Req() req: Request) {
    const userAgent = req.headers['user-agent'];
    const ipAddress = (req.headers['x-forwarded-for'] as string) || req.ip;
    return this.authService.appleAuth(
      dto.identityToken,
      dto.firstName,
      dto.lastName,
      userAgent,
      ipAddress,
    );
  }

  // ==================== EMAIL TASDIQLASH ====================

  @Post('send-verification-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Email tasdiqlash uchun OTP yuborish',
    description: 'Emailga 6 xonali tasdiqlash kodi yuboriladi. 60 soniya cooldown, soatiga 5 ta limit.',
  })
  @ApiBody({ type: SendOtpDto })
  @ApiResponse({
    status: 200,
    description: 'OTP yuborildi',
    schema: { example: { message: 'Tasdiqlash kodi ali@example.com manziliga yuborildi' } },
  })
  @ApiResponse({ status: 400, description: 'Cooldown yoki limit xatosi' })
  async sendVerificationOtp(@Body() sendOtpDto: SendOtpDto) {
    return this.authService.sendVerificationOtp(sendOtpDto.email);
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Emailni tasdiqlash',
    description: 'Yuborilgan OTP kodni tekshirish orqali emailni tasdiqlash',
  })
  @ApiBody({ type: VerifyEmailDto })
  @ApiResponse({
    status: 200,
    description: 'Email muvaffaqiyatli tasdiqlandi',
    schema: { example: { message: 'Email muvaffaqiyatli tasdiqlandi', user: {} } },
  })
  @ApiResponse({ status: 400, description: 'OTP noto\'g\'ri yoki muddati tugagan' })
  async verifyEmail(@Body() verifyEmailDto: VerifyEmailDto) {
    return this.authService.verifyEmail(
      verifyEmailDto.email,
      verifyEmailDto.otp,
    );
  }

  // ==================== PAROL TIKLASH ====================

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Parol tiklash uchun OTP yuborish',
    description: 'Emailga parol tiklash kodi yuboriladi',
  })
  @ApiBody({ type: ForgotPasswordDto })
  @ApiResponse({
    status: 200,
    description: 'OTP yuborildi',
    schema: { example: { message: 'Tasdiqlash kodi ali@example.com manziliga yuborildi' } },
  })
  async forgotPassword(@Body() forgotPasswordDto: ForgotPasswordDto) {
    return this.authService.sendPasswordResetOtp(forgotPasswordDto.email);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Parolni tiklash',
    description: 'OTP kodni tekshirish va yangi parol o\'rnatish',
  })
  @ApiBody({ type: ResetPasswordDto })
  @ApiResponse({
    status: 200,
    description: 'Parol muvaffaqiyatli tiklandi',
    schema: { example: { message: 'Parol muvaffaqiyatli tiklandi. Yangi parol bilan kiring.' } },
  })
  @ApiResponse({ status: 400, description: 'OTP noto\'g\'ri yoki muddati tugagan' })
  async resetPassword(@Body() resetPasswordDto: ResetPasswordDto) {
    return this.authService.resetPassword(
      resetPasswordDto.email,
      resetPasswordDto.otp,
      resetPasswordDto.newPassword,
    );
  }
}
