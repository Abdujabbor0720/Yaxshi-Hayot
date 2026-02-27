import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

/**
 * Email yuborish xizmati.
 * SMTP orqali email yuborish, OTP tasdiqlash va parol tiklash uchun ishlatiladi.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private transporter: nodemailer.Transporter;

  constructor(private readonly configService: ConfigService) {
    this.transporter = nodemailer.createTransport({
      host: this.configService.get<string>('smtp.host'),
      port: this.configService.get<number>('smtp.port'),
      secure: false,
      auth: {
        user: this.configService.get<string>('smtp.user'),
        pass: this.configService.get<string>('smtp.password'),
      },
    });
  }

  /**
   * Email tasdiqlash uchun OTP yuborish
   * @param to - Qabul qiluvchi email
   * @param otp - Bir martalik tasdiqlash kodi
   */
  async sendVerificationOtp(to: string, otp: string): Promise<void> {
    const from = this.configService.get<string>('smtp.from');
    try {
      await this.transporter.sendMail({
        from,
        to,
        subject: '📧 Email tasdiqlash - Yaxshi Hayot',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 20px;">
            <h2 style="color: #2c3e50; text-align: center;">Yaxshi Hayot - Email Tasdiqlash</h2>
            <div style="background: #f8f9fa; border-radius: 10px; padding: 30px; text-align: center;">
              <p style="font-size: 16px; color: #555;">Sizning tasdiqlash kodingiz:</p>
              <h1 style="font-size: 36px; color: #2c3e50; letter-spacing: 8px; margin: 20px 0;">${otp}</h1>
              <p style="font-size: 14px; color: #888;">Kod 5 daqiqa ichida amal qiladi</p>
            </div>
            <p style="font-size: 12px; color: #aaa; text-align: center; margin-top: 20px;">
              Agar siz bu so'rovni yubormagan bo'lsangiz, bu xabarni e'tiborsiz qoldiring.
            </p>
          </div>
        `,
      });
      this.logger.log(`OTP yuborildi: ${to}`);
    } catch (error) {
      this.logger.error(`Email yuborishda xatolik: ${to}`, error);
      throw error;
    }
  }

  /**
   * Parol tiklash uchun OTP yuborish
   * @param to - Qabul qiluvchi email
   * @param otp - Bir martalik tasdiqlash kodi
   */
  async sendPasswordResetOtp(to: string, otp: string): Promise<void> {
    const from = this.configService.get<string>('smtp.from');
    try {
      await this.transporter.sendMail({
        from,
        to,
        subject: '🔑 Parol tiklash - Yaxshi Hayot',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 20px;">
            <h2 style="color: #e74c3c; text-align: center;">Parol Tiklash</h2>
            <div style="background: #fff3f3; border-radius: 10px; padding: 30px; text-align: center;">
              <p style="font-size: 16px; color: #555;">Parol tiklash kodingiz:</p>
              <h1 style="font-size: 36px; color: #e74c3c; letter-spacing: 8px; margin: 20px 0;">${otp}</h1>
              <p style="font-size: 14px; color: #888;">Kod 5 daqiqa ichida amal qiladi</p>
            </div>
            <p style="font-size: 12px; color: #aaa; text-align: center; margin-top: 20px;">
              Agar siz parol tiklashni so'ramagan bo'lsangiz, bu xabarni e'tiborsiz qoldiring.
            </p>
          </div>
        `,
      });
      this.logger.log(`Parol tiklash OTP yuborildi: ${to}`);
    } catch (error) {
      this.logger.error(`Email yuborishda xatolik: ${to}`, error);
      throw error;
    }
  }

  /**
   * Hisobga yangi admin tayinlangani haqida xabar yuborish
   */
  async sendAdminNotification(to: string, adminName: string): Promise<void> {
    const from = this.configService.get<string>('smtp.from');
    try {
      await this.transporter.sendMail({
        from,
        to,
        subject: '🛡️ Admin huquqi berildi - Yaxshi Hayot',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 20px;">
            <h2 style="color: #27ae60; text-align: center;">Tabriklaymiz, ${adminName}!</h2>
            <div style="background: #f0fff4; border-radius: 10px; padding: 30px; text-align: center;">
              <p style="font-size: 16px; color: #555;">
                Sizga <strong>Yaxshi Hayot</strong> platformasida administrator huquqi berildi.
              </p>
              <p style="font-size: 14px; color: #888;">
                Endi siz admin panelidan foydalanishingiz mumkin.
              </p>
            </div>
          </div>
        `,
      });
    } catch (error) {
      this.logger.error(`Admin xabari yuborishda xatolik: ${to}`, error);
    }
  }
}
