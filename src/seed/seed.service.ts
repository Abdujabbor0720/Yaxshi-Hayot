import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User, UserRole } from '../users/entities/user.entity.js';

/**
 * ============================================================================
 * SUPERADMIN SEED — .env dan qat'iy belgilangan 2 ta superadmin
 * ============================================================================
 *
 * Superadminlar FAQAT .env orqali belgilanadi:
 *   ADMIN_EMAIL1 / ADMIN_PASSWORD1
 *   ADMIN_EMAIL2 / ADMIN_PASSWORD2
 *
 * Superadmin boshqa hech kim tomonidan yaratib bo'LMAYDI.
 * Ular tizimning eng yuqori darajadagi foydalanuvchilari.
 */
@Injectable()
export class SeedService implements OnModuleInit {
  private readonly logger = new Logger(SeedService.name);
  private readonly SALT_ROUNDS = 12;

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly configService: ConfigService,
  ) {}

  /** Ilova ishga tushganda superadminlarni yaratish */
  async onModuleInit() {
    await this.seedSuperadmins();
  }

  /** .env dan superadmin hisoblarni yaratish (agar mavjud bo'lmasa) */
  private async seedSuperadmins() {
    const superadmins = [
      {
        email: this.configService.get<string>('ADMIN_EMAIL1'),
        password: this.configService.get<string>('ADMIN_PASSWORD1'),
      },
      {
        email: this.configService.get<string>('ADMIN_EMAIL2'),
        password: this.configService.get<string>('ADMIN_PASSWORD2'),
      },
    ];

    for (const admin of superadmins) {
      if (!admin.email || !admin.password) {
        this.logger.warn(
          '⚠️ ADMIN_EMAIL yoki ADMIN_PASSWORD .env da topilmadi. ' +
          'Superadmin yaratilmadi.',
        );
        continue;
      }

      const exists = await this.userRepository.findOne({
        where: { email: admin.email },
      });

      if (!exists) {
        const hashedPassword = await bcrypt.hash(
          admin.password,
          this.SALT_ROUNDS,
        );

        // Email'dan ism va username yaratish (@ gacha qism)
        const emailPrefix = admin.email.split('@')[0] || 'Superadmin';
        const username = `sa_${emailPrefix}`.slice(0, 32);

        const user = this.userRepository.create({
          firstName: emailPrefix,
          lastName: 'Superadmin',
          email: admin.email,
          username,
          password: hashedPassword,
          role: UserRole.SUPERADMIN,
          isEmailVerified: true,
          isActive: true,
        });

        await this.userRepository.save(user);
        this.logger.log(`✅ Superadmin yaratildi: ${admin.email}`);
      } else {
        // Mavjud bo'lsa — har doim SUPERADMIN rolini ta'minlash
        if (exists.role !== UserRole.SUPERADMIN) {
          exists.role = UserRole.SUPERADMIN;
          exists.isEmailVerified = true;
          exists.isActive = true;
          await this.userRepository.save(exists);
          this.logger.log(`✅ Superadmin roli yangilandi: ${admin.email}`);
        } else {
          this.logger.log(`ℹ️ Superadmin allaqachon mavjud: ${admin.email}`);
        }
      }
    }
  }
}
