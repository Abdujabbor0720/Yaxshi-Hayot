import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SeedService } from './seed.service.js';
import { User } from '../users/entities/user.entity.js';

/**
 * Seed moduli - boshlang'ich ma'lumotlarni yaratish (superadminlar)
 */
@Module({
  imports: [TypeOrmModule.forFeature([User])],
  providers: [SeedService],
})
export class SeedModule {}
