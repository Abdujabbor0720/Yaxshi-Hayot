import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString, Length } from 'class-validator';

/** Email tasdiqlash uchun OTP yuborish */
export class SendOtpDto {
  @ApiProperty({
    example: 'ali@example.com',
    description: 'OTP yuboriladigan email manzil',
  })
  @IsEmail()
  @IsNotEmpty()
  email: string;
}

/** Email tasdiqlash uchun OTP tekshirish */
export class VerifyEmailDto {
  @ApiProperty({
    example: 'ali@example.com',
    description: 'Tasdiqlanadigan email manzil',
  })
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @ApiProperty({
    example: '123456',
    description: '6 xonali tasdiqlash kodi',
  })
  @IsString()
  @IsNotEmpty()
  @Length(6, 6, { message: 'OTP 6 xonali bo\'lishi kerak' })
  otp: string;
}

/** Parol tiklash so'rovi */
export class ForgotPasswordDto {
  @ApiProperty({
    example: 'ali@example.com',
    description: 'Parol tiklanadigan email manzil',
  })
  @IsEmail()
  @IsNotEmpty()
  email: string;
}

/** Parol tiklash - OTP va yangi parol */
export class ResetPasswordDto {
  @ApiProperty({
    example: 'ali@example.com',
    description: 'Email manzil',
  })
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @ApiProperty({
    example: '123456',
    description: '6 xonali tasdiqlash kodi',
  })
  @IsString()
  @IsNotEmpty()
  @Length(6, 6, { message: 'OTP 6 xonali bo\'lishi kerak' })
  otp: string;

  @ApiProperty({
    example: 'NewStr0ng@Pass',
    description: 'Yangi parol (kamida 8 ta belgi)',
  })
  @IsString()
  @IsNotEmpty()
  @Length(8, 64)
  newPassword: string;
}
