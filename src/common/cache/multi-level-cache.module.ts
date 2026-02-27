import { Global, Module } from '@nestjs/common';
import { MultiLevelCacheService } from './multi-level-cache.service.js';

/**
 * Ko'p darajali kesh moduli.
 * Global — barcha modullarda inject qilish mumkin.
 */
@Global()
@Module({
  providers: [MultiLevelCacheService],
  exports: [MultiLevelCacheService],
})
export class MultiLevelCacheModule {}
