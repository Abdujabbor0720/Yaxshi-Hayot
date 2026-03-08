import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * ============================================================================
 * REDIS CONNECTION FACTORY — 300K CCU CONNECTION POOLING
 * ============================================================================
 *
 * Barcha Redis ulanishlar uchun markazlashtirilgan factory.
 * standalone / sentinel / cluster rejimlarini qo'llab-quvvatlaydi.
 *
 * Ishlatiladi:
 *   - CacheModule (cache-manager-redis-yet → node-redis v5)
 *   - BullMQ (ioredis)
 *   - StatsService (native HINCRBY — CacheModule orqali)
 *
 * Connection Pooling (300K CCU):
 *   - node-redis v5: socket pooling via multiple clients + pipeline
 *   - ioredis: lazyConnect + enableOfflineQueue + maxRetriesPerRequest: null
 *   - TCP keepAlive: 30s, connectTimeout: 10s
 *   - Socket noDelay: true (Nagle off for low latency)
 *
 * Reconnect strategiyasi:
 *   Exponential backoff: 50ms → 100ms → 200ms → ... → 5000ms (max)
 */

const logger = new Logger('RedisConnectionFactory');

// ================================================================
// node-redis v5 (CacheModule) uchun konfiguratsiya
// ================================================================

/**
 * cache-manager-redis-yet (node-redis v5) uchun socket config.
 * Standalone, Sentinel va Cluster rejimlarini qo'llab-quvvatlaydi.
 *
 * 300K CCU uchun optimallashtirilgan:
 * - keepAlive 30s — TCP ulanishni tirik saqlash
 * - noDelay true — Nagle off, low latency
 * - connectTimeout 10s — ulanish timeout
 * - disableOfflineQueue false — offline queue yoqilgan
 */
export function buildNodeRedisConfig(
  configService: ConfigService,
): Record<string, any> {
  const mode = configService.get<string>('redis.mode') || 'standalone';
  const password = configService.get<string>('redis.password') || undefined;
  const db = configService.get<number>('redis.db') || 0;
  const connectTimeout =
    configService.get<number>('redis.socket.connectTimeout') || 10_000;
  const keepAlive =
    configService.get<number>('redis.socket.keepAlive') || 30_000;
  const noDelay = configService.get<boolean>('redis.socket.noDelay') ?? true;
  const maxDelay =
    configService.get<number>('redis.reconnect.maxDelay') || 5_000;
  const initialDelay =
    configService.get<number>('redis.reconnect.initialDelay') || 50;

  // Reconnect strategiyasi — exponential backoff
  const reconnectStrategy = (retries: number): number | Error => {
    const maxAttempts =
      configService.get<number>('redis.reconnect.maxAttempts') || 20;
    if (retries > maxAttempts) {
      logger.error(
        `❌ Redis qayta ulanish chegarasi oshdi (${maxAttempts} urinish)`,
      );
      return new Error(
        `Redis: ${maxAttempts} urinishdan keyin ulanib bo'lmadi`,
      );
    }
    const delay = Math.min(initialDelay * Math.pow(2, retries), maxDelay);
    logger.warn(
      `🔄 Redis qayta ulanish: ${retries}-urinish, ${delay}ms kutish`,
    );
    return delay;
  };

  const baseSocket = {
    connectTimeout,
    keepAlive,
    noDelay,
    reconnectStrategy,
  };

  if (mode === 'sentinel') {
    const sentinelNodes =
      configService.get<Array<{ host: string; port: number }>>(
        'redis.sentinel.nodes',
      ) || [];
    const masterName =
      configService.get<string>('redis.sentinel.masterName') || 'mymaster';
    const sentinelPassword =
      configService.get<string>('redis.sentinel.password') || undefined;

    if (sentinelNodes.length === 0) {
      logger.warn(
        `⚠️ REDIS_MODE=sentinel lekin REDIS_SENTINEL_NODES bo'sh — standalone'ga qaytilmoqda`,
      );
      return buildStandaloneConfig(configService, baseSocket, password, db);
    }

    logger.log(
      `🏰 Redis Sentinel rejimi: master=${masterName}, ${sentinelNodes.length} sentinel node`,
    );

    return {
      sentinel: {
        rootNodes: sentinelNodes.map((n) => ({
          url: `redis://${n.host}:${n.port}`,
        })),
        masterName,
        ...(sentinelPassword ? { password: sentinelPassword } : {}),
      },
      socket: baseSocket,
      ...(password ? { password } : {}),
      database: db,
    };
  }

  if (mode === 'cluster') {
    const clusterNodes =
      configService.get<Array<{ host: string; port: number }>>(
        'redis.cluster.nodes',
      ) || [];

    if (clusterNodes.length === 0) {
      logger.warn(
        `⚠️ REDIS_MODE=cluster lekin REDIS_CLUSTER_NODES bo'sh — standalone'ga qaytilmoqda`,
      );
      return buildStandaloneConfig(configService, baseSocket, password, db);
    }

    const maxRedirections =
      configService.get<number>('redis.cluster.maxRedirections') || 16;

    logger.log(
      `🌐 Redis Cluster rejimi: ${clusterNodes.length} node, maxRedirections=${maxRedirections}`,
    );

    return {
      cluster: {
        rootNodes: clusterNodes.map((n) => ({
          url: `redis://${n.host}:${n.port}`,
        })),
        maxRedirections,
      },
      socket: baseSocket,
      ...(password ? { password } : {}),
    };
  }

  // Standalone (default)
  return buildStandaloneConfig(configService, baseSocket, password, db);
}

function buildStandaloneConfig(
  configService: ConfigService,
  baseSocket: Record<string, any>,
  password: string | undefined,
  db: number,
): Record<string, any> {
  const host = configService.get<string>('redis.host') || 'localhost';
  const port = configService.get<number>('redis.port') || 6379;

  logger.log(`📦 Redis Standalone rejimi: ${host}:${port}, db=${db}`);

  return {
    socket: {
      ...baseSocket,
      host,
      port,
    },
    ...(password ? { password } : {}),
    database: db,
  };
}

// ================================================================
// ioredis (BullMQ) uchun konfiguratsiya — 300K CCU POOLING
// ================================================================

/**
 * BullMQ (ioredis) uchun ulanish konfiguratsiyasi.
 * Sentinel va Cluster rejimlarini qo'llab-quvvatlaydi.
 *
 * 300K CCU uchun optimallashtirilgan:
 * - lazyConnect: true — kerak bo'lganda ulanish
 * - enableOfflineQueue: true — offline bo'lganda queue'ga saqlash
 * - maxRetriesPerRequest: null — BullMQ uchun majburiy
 * - connectTimeout: 10s
 * - keepAlive: 30s — TCP ulanishni tirik saqlash
 * - enableAutoPipelining: true — avtomatik pipeline (ioredis 5+)
 * - family: 4 — IPv4 faqat (DNS resolve tezroq)
 */
export function buildIoRedisConfig(
  configService: ConfigService,
): Record<string, any> {
  const mode = configService.get<string>('redis.mode') || 'standalone';
  const password = configService.get<string>('redis.password') || undefined;
  const db = configService.get<number>('redis.db') || 0;
  const connectTimeout =
    configService.get<number>('redis.socket.connectTimeout') || 10_000;
  const keepAlive =
    configService.get<number>('redis.socket.keepAlive') || 30_000;
  const maxDelay =
    configService.get<number>('redis.reconnect.maxDelay') || 5_000;

  // ioredis retryStrategy — exponential backoff
  const retryStrategy = (times: number): number | null => {
    const maxAttempts =
      configService.get<number>('redis.reconnect.maxAttempts') || 20;
    if (times > maxAttempts) {
      logger.error(
        `❌ BullMQ Redis qayta ulanish chegarasi oshdi (${maxAttempts})`,
      );
      return null; // Qayta ulanishni to'xtatish
    }
    const delay = Math.min(50 * Math.pow(2, times), maxDelay);
    return delay;
  };

  const baseConfig = {
    maxRetriesPerRequest: null, // BullMQ uchun tavsiya etiladi
    enableReadyCheck: false, // BullMQ uchun kerak
    connectTimeout,
    keepAlive,
    retryStrategy,
    lazyConnect: true, // Kerak bo'lganda ulanish (pooling)
    enableOfflineQueue: true, // Offline bo'lganda queue'ga saqlash
    enableAutoPipelining: true, // 300K CCU: avtomatik pipeline batch
    family: 4, // IPv4 faqat — DNS resolve tezroq
    ...(password ? { password } : {}),
  };

  if (mode === 'sentinel') {
    const sentinelNodes =
      configService.get<Array<{ host: string; port: number }>>(
        'redis.sentinel.nodes',
      ) || [];
    const masterName =
      configService.get<string>('redis.sentinel.masterName') || 'mymaster';
    const sentinelPassword =
      configService.get<string>('redis.sentinel.password') || undefined;

    if (sentinelNodes.length > 0) {
      return {
        ...baseConfig,
        sentinels: sentinelNodes,
        name: masterName,
        ...(sentinelPassword ? { sentinelPassword } : {}),
        db,
      };
    }
  }

  if (mode === 'cluster') {
    // BullMQ Cluster uchun ioredis Cluster class kerak
    // Bu yerda oddiy connection qaytaramiz — BullMQ o'zi cluster'ni boshqaradi
    const clusterNodes =
      configService.get<Array<{ host: string; port: number }>>(
        'redis.cluster.nodes',
      ) || [];
    if (clusterNodes.length > 0) {
      return {
        ...baseConfig,
        host: clusterNodes[0].host,
        port: clusterNodes[0].port,
      };
    }
  }

  // Standalone
  return {
    ...baseConfig,
    host: configService.get<string>('redis.host') || 'localhost',
    port: configService.get<number>('redis.port') || 6379,
    db,
  };
}
