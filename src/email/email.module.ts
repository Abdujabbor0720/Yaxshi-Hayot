import { Module, Global } from '@nestjs/common';
import { EmailService } from './email.service.js';

/**
 * Email moduli - global modul sifatida barcha modullarga email xizmatini taqdim etadi
 */
@Global()
@Module({
  providers: [EmailService],
  exports: [EmailService],
})
export class EmailModule {}
