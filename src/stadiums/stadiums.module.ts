import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StadiumsService } from './stadiums.service.js';
import { StadiumsController } from './stadiums.controller.js';
import { StadiumCountersService } from './stadium-counters.service.js';
import { StadiumRankingService } from './stadium-ranking.service.js';
import { Stadium } from './entities/stadium.entity.js';
import { Region } from './entities/region.entity.js';
import { District } from './entities/district.entity.js';
import { CallLog } from './entities/call-log.entity.js';
import { GeocodingService } from './geocoding.service.js';
import { StatsModule } from '../stats/stats.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Stadium, Region, District, CallLog]),
    StatsModule,
  ],
  controllers: [StadiumsController],
  providers: [
    StadiumsService,
    GeocodingService,
    StadiumCountersService,
    StadiumRankingService,
  ],
  exports: [
    StadiumsService,
    GeocodingService,
    StadiumCountersService,
    StadiumRankingService,
  ],
})
export class StadiumsModule {}
