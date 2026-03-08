import { Module, Global } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BunnyStorageService } from './storage.service.js';
import { StorageController } from './storage.controller.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { User } from '../users/entities/user.entity.js';

/**
 * Storage moduli — Bunny.net CDN orqali fayl yuklash va boshqarish.
 * @Global() — barcha modullarga BunnyStorageService ni taqdim etadi.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Stadium, User])],
  controllers: [StorageController],
  providers: [BunnyStorageService],
  exports: [BunnyStorageService],
})
export class StorageModule {}
