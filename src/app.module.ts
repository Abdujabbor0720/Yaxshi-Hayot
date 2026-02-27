import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { CacheModule } from '@nestjs/cache-manager';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD } from '@nestjs/core';
import {
  databaseConfig,
  jwtConfig,
  appConfig,
  redisConfig,
  smtpConfig,
} from './config/index.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { StadiumsModule } from './stadiums/stadiums.module.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { CommentsModule } from './comments/comments.module.js';
import { RatingsModule } from './ratings/ratings.module.js';
import { SearchModule } from './search/search.module.js';
import { AdminModule } from './admin/admin.module.js';
import { EmailModule } from './email/email.module.js';
import { MultiLevelCacheModule } from './common/cache/multi-level-cache.module.js';
import { MetricsModule } from './common/metrics/metrics.module.js';
import { OtpModule } from './otp/otp.module.js';
import { SeedModule } from './seed/seed.module.js';
import { ChatModule } from './chat/chat.module.js';
import { BullModule } from '@nestjs/bullmq';
import { ModerationModule } from './moderation/moderation.module.js';
import { StatsModule } from './stats/stats.module.js';
import { AnalysisModule } from './analysis/analysis.module.js';
import { FavoritesModule } from './favorites/favorites.module.js';
import { SettingsModule } from './settings/settings.module.js';
import {
  buildNodeRedisConfig,
  buildIoRedisConfig,
} from './common/redis/redis-connection.factory.js';

@Module({
  imports: [
    // Konfiguratsiya
    ConfigModule.forRoot({
      isGlobal: true,
      load: [databaseConfig, jwtConfig, appConfig, redisConfig, smtpConfig],
      envFilePath: '.env',
    }),

    // Ma'lumotlar bazasi (PostgreSQL)
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('database.host'),
        port: configService.get<number>('database.port'),
        username: configService.get<string>('database.username'),
        password: configService.get<string>('database.password'),
        database: configService.get<string>('database.database'),
        autoLoadEntities: true,
        synchronize: configService.get<string>('app.env') === 'development',
        logging: configService.get<string>('app.env') === 'development'
          ? ['error', 'warn', 'migration']
          : false,
        // 500K+ foydalanuvchi uchun optimizatsiya
        extra: {
          max: 50, // Maksimal ulanishlar soni
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 5000,
          statement_timeout: 30000, // So'rov vaqti chegarasi (30 soniya)
        },
      }),
    }),

    // Redis kesh — 300K+ CCU uchun optimallashtirilgan
    CacheModule.registerAsync({
      isGlobal: true,
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) => {
        const config: any = {
          ttl: (configService.get<number>('redis.ttl') || 300) * 1000,
        };

        // Redis ulanishni faqat REDIS_HOST mavjud bo'lganda sozlash
        try {
          const { redisStore } = await import('cache-manager-redis-yet');
          config.store = redisStore;

          // RedisConnectionFactory orqali standalone/sentinel/cluster config
          const redisConfig = buildNodeRedisConfig(configService);
          Object.assign(config, redisConfig);
        } catch {
          // Redis mavjud bo'lmasa, in-memory kesh ishlatiladi
        }

        return config;
      },
    }),

    // Jadval boshqaruvi (cron ishlar)
    ScheduleModule.forRoot(),

    // BullMQ — Redis orqali async navbat (AI moderatsiya uchun)
    // RedisConnectionFactory orqali standalone/sentinel/cluster config
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        connection: buildIoRedisConfig(configService),
        skipVersionCheck: true, // Redis 5.x da ogohlantirish chiqmaslik uchun
      }),
    }),

    // Tezlik cheklash
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        throttlers: [
          {
            ttl: configService.get<number>('THROTTLE_TTL') || 60000,
            limit: configService.get<number>('THROTTLE_LIMIT') || 60,
          },
        ],
      }),
    }),

    // Asosiy modullar
    MultiLevelCacheModule,
    MetricsModule,
    EmailModule,
    OtpModule,
    AuthModule,
    UsersModule,
    StadiumsModule,
    BookingsModule,
    CommentsModule,
    RatingsModule,
    SearchModule,
    AdminModule,
    SeedModule,
    ChatModule,
    ModerationModule,
    StatsModule,
    AnalysisModule,
    FavoritesModule,
    SettingsModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
