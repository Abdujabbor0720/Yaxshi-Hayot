import { registerAs } from '@nestjs/config';

/**
 * ============================================================================
 * REDIS ULANISH SOZLAMALARI — 300K+ CCU uchun optimizatsiya
 * ============================================================================
 *
 * Rejimlar:
 *   REDIS_MODE=standalone  → Bitta Redis server (development, default)
 *   REDIS_MODE=sentinel    → Redis Sentinel (HA failover)
 *   REDIS_MODE=cluster     → Redis Cluster (horizontal scaling)
 *
 * Connection Pool:
 *   - CacheModule: cache-manager-redis-yet (node-redis v5) — bitta client
 *   - BullMQ: ioredis — maxRetriesPerRequest=null, enableReadyCheck=false
 *   - Native: StatsService HINCRBY — shared client from CacheModule
 *
 * Socket:
 *   - connectTimeout: 10s (ilk ulanish)
 *   - keepAlive: 30s (TCP keep-alive — cloud idle timeout'dan past)
 *   - reconnectStrategy: exponential backoff (50ms → 5s max)
 */
export default registerAs('redis', () => ({
  // ── Asosiy ulanish ──
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  password: process.env.REDIS_PASSWORD || '',
  ttl: parseInt(process.env.REDIS_TTL || '300', 10),
  db: parseInt(process.env.REDIS_DB || '0', 10),

  // ── Rejim: standalone | sentinel | cluster ──
  mode: (process.env.REDIS_MODE || 'standalone') as
    | 'standalone'
    | 'sentinel'
    | 'cluster',

  // ── Sentinel sozlamalari ──
  sentinel: {
    masterName: process.env.REDIS_SENTINEL_MASTER || 'mymaster',
    // Sentinel nodes: "host1:port1,host2:port2,host3:port3"
    nodes: (process.env.REDIS_SENTINEL_NODES || '')
      .split(',')
      .filter(Boolean)
      .map((node) => {
        const [host, port] = node.trim().split(':');
        return {
          host: host || 'localhost',
          port: parseInt(port || '26379', 10),
        };
      }),
    password: process.env.REDIS_SENTINEL_PASSWORD || '',
  },

  // ── Cluster sozlamalari ──
  cluster: {
    // Cluster nodes: "host1:port1,host2:port2,host3:port3"
    nodes: (process.env.REDIS_CLUSTER_NODES || '')
      .split(',')
      .filter(Boolean)
      .map((node) => {
        const [host, port] = node.trim().split(':');
        return {
          host: host || 'localhost',
          port: parseInt(port || '6379', 10),
        };
      }),
    maxRedirections: parseInt(
      process.env.REDIS_CLUSTER_MAX_REDIRECTIONS || '16',
      10,
    ),
    scaleReads: process.env.REDIS_CLUSTER_SCALE_READS || 'slave',
  },

  // ── Socket sozlamalari (barcha rejimlar uchun) ──
  socket: {
    connectTimeout: parseInt(process.env.REDIS_CONNECT_TIMEOUT || '10000', 10),
    keepAlive: parseInt(process.env.REDIS_KEEPALIVE || '30000', 10),
    noDelay: true, // TCP Nagle algoritmini o'chirish (latency muhim)
  },

  // ── Reconnect strategiyasi ──
  reconnect: {
    maxDelay: parseInt(process.env.REDIS_RECONNECT_MAX_DELAY || '5000', 10),
    initialDelay: 50, // Boshlang'ich qayta ulanish vaqti (ms)
    maxAttempts: parseInt(process.env.REDIS_RECONNECT_MAX_ATTEMPTS || '20', 10),
  },

  // ── Pipeline sozlamalari ──
  pipeline: {
    batchSize: parseInt(process.env.REDIS_PIPELINE_BATCH_SIZE || '100', 10),
    flushIntervalMs: parseInt(
      process.env.REDIS_PIPELINE_FLUSH_INTERVAL || '50',
      10,
    ),
  },
}));
