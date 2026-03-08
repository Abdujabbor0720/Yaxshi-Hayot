import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User, UserRole } from '../users/entities/user.entity.js';

/**
 * ============================================================================
 * SUPERADMIN SEED  Telegram ID orqali 2 ta superadmin
 * ============================================================================
 *
 * Superadminlar FAQAT .env orqali belgilanadi:
 *   ADMIN_TELEGRAM_ID1  Birinchi superadmin Telegram ID
 *   ADMIN_TELEGRAM_ID2  Ikkinchi superadmin Telegram ID
 *
 * Superadmin boshqa hech kim tomonidan yaratib bo'LMAYDI.
 * Ular tizimning eng yuqori darajadagi foydalanuvchilari.
 *
 * Telegram ID ni @userinfobot orqali olish mumkin.
 */
@Injectable()
export class SeedService implements OnModuleInit {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly configService: ConfigService,
  ) {}

  async onModuleInit() {
    await this.seedSuperadmins();
  }

  private async seedSuperadmins() {
    const superadmins = [
      {
        telegramId: this.configService.get<string>('ADMIN_TELEGRAM_ID1'),
        label: 'Superadmin 1',
      },
      {
        telegramId: this.configService.get<string>('ADMIN_TELEGRAM_ID2'),
        label: 'Superadmin 2',
      },
    ];

    for (const admin of superadmins) {
      if (!admin.telegramId || admin.telegramId === 'YOUR_TELEGRAM_ID') {
        this.logger.warn(
          `ADMIN_TELEGRAM_ID .env da to'g'ri sozlanmagan. ${admin.label} yaratilmadi.`,
        );
        continue;
      }

      const exists = await this.userRepository.findOne({
        where: { telegramId: admin.telegramId },
      });

      if (!exists) {
        const user = this.userRepository.create({
          telegramId: admin.telegramId,
          firstName: admin.label,
          lastName: 'Admin',
          username: null,
          email: null,
          phone: undefined,
          role: UserRole.SUPERADMIN,
          isActive: true,
        });

        await this.userRepository.save(user);
        this.logger.log(
          `Superadmin yaratildi: ${admin.label} (tgId=${admin.telegramId})`,
        );
      } else {
        // Mavjud  rolni superadmin qilish (agar boshqa rol bo'lsa)
        if (exists.role !== UserRole.SUPERADMIN) {
          exists.role = UserRole.SUPERADMIN;
          exists.isActive = true;
          await this.userRepository.save(exists);
          this.logger.log(
            `Superadmin yangilandi: ${exists.firstName} (tgId=${admin.telegramId})`,
          );
        } else {
          this.logger.log(
            `Superadmin mavjud: ${exists.firstName} (tgId=${admin.telegramId})`,
          );
        }
      }
    }
  }
}
