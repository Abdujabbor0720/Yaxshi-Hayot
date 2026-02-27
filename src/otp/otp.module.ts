import { Module, Global } from '@nestjs/common';
import { OtpService } from './otp.service.js';

/**
 * OTP moduli - global modul sifatida barcha modullarga OTP xizmatini taqdim etadi
 */
@Global()
@Module({
  providers: [OtpService],
  exports: [OtpService],
})
export class OtpModule {}
