import {
  Injectable,
  BadRequestException,
  Logger,
  Inject,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { ConfigService } from '@nestjs/config';
import { EmailService } from '../email/email.service.js';

/**
 * OTP (bir martalik parol) xizmati.
 * Redis orqali OTP saqlash, cooldown va soatlik limitni boshqarish.
 */
@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);
  /** OTP amal qilish muddati (sekundlarda) */
  private readonly otpExpiry: number;
  /** Qayta yuborish uchun kutish vaqti (sekundlarda) */
  private readonly otpCooldown: number;
  /** Soatiga maksimal OTP soni */
  private readonly otpMaxPerHour: number;

  constructor(
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
  ) {
    this.otpExpiry = parseInt(
      this.configService.get<string>('OTP_EXPIRY_SECONDS') || '300',
      10,
    );
    this.otpCooldown = parseInt(
      this.configService.get<string>('OTP_COOLDOWN_SECONDS') || '60',
      10,
    );
    this.otpMaxPerHour = parseInt(
      this.configService.get<string>('OTP_MAX_PER_HOUR') || '5',
      10,
    );
  }

  /**
   * 6 xonali tasodifiy OTP generatsiya qilish
   */
  private generateOtp(): string {
    return Math.floor(100000 + Math.random() * 900000).toString();
  }

  /**
   * Email tasdiqlash uchun OTP yuborish
   * @param email - Foydalanuvchi emaili
   * @param purpose - Maqsad: 'verify' yoki 'reset'
   */
  async sendOtp(email: string, purpose: 'verify' | 'reset'): Promise<{ message: string }> {
    const cooldownKey = `otp:cooldown:${purpose}:${email}`;
    const hourlyKey = `otp:hourly:${purpose}:${email}`;
    const otpKey = `otp:${purpose}:${email}`;

    // Cooldown tekshiruvi - 60 soniya kutish
    const cooldownExists = await this.cacheManager.get(cooldownKey);
    if (cooldownExists) {
      throw new BadRequestException(
        `Iltimos, ${this.otpCooldown} soniya kutib turing va qaytadan urinib ko'ring`,
      );
    }

    // Soatlik limit tekshiruvi
    const hourlyCount = await this.cacheManager.get<number>(hourlyKey);
    if (hourlyCount && hourlyCount >= this.otpMaxPerHour) {
      throw new BadRequestException(
        `Soatiga maksimal ${this.otpMaxPerHour} ta OTP yuborilishi mumkin. Keyinroq urinib ko'ring`,
      );
    }

    // OTP generatsiya qilish va saqlash
    const otp = this.generateOtp();

    // OTP ni Redis ga saqlash (5 daqiqa amal qilish muddati bilan)
    await this.cacheManager.set(otpKey, otp, this.otpExpiry * 1000);

    // Cooldown o'rnatish (60 soniya)
    await this.cacheManager.set(cooldownKey, true, this.otpCooldown * 1000);

    // Soatlik hisoblagichni yangilash
    const newCount = (hourlyCount || 0) + 1;
    await this.cacheManager.set(hourlyKey, newCount, 3600 * 1000);

    // Email yuborish
    if (purpose === 'verify') {
      await this.emailService.sendVerificationOtp(email, otp);
    } else {
      await this.emailService.sendPasswordResetOtp(email, otp);
    }

    this.logger.log(`OTP yuborildi (${purpose}): ${email}`);

    return {
      message: `Tasdiqlash kodi ${email} manziliga yuborildi`,
    };
  }

  /**
   * OTP ni tekshirish
   * @param email - Foydalanuvchi emaili
   * @param otp - Kiritilgan OTP
   * @param purpose - Maqsad: 'verify' yoki 'reset'
   * @returns true agar OTP to'g'ri bo'lsa
   */
  async verifyOtp(
    email: string,
    otp: string,
    purpose: 'verify' | 'reset',
  ): Promise<boolean> {
    const otpKey = `otp:${purpose}:${email}`;
    const storedOtp = await this.cacheManager.get<string>(otpKey);

    if (!storedOtp) {
      throw new BadRequestException('OTP muddati tugagan yoki topilmadi');
    }

    if (storedOtp !== otp) {
      throw new BadRequestException('OTP noto\'g\'ri');
    }

    // OTP ni ishlatilgandan keyin o'chirish
    await this.cacheManager.del(otpKey);

    return true;
  }
}
