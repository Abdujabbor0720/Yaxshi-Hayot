import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import { UnifiedResponseInterceptor } from './common/interceptors/unified-response.interceptor.js';
import { HttpMetricsInterceptor } from './common/interceptors/http-metrics.interceptor.js';
import { MetricsService } from './common/metrics/metrics.service.js';
import { I18nService } from './common/i18n/i18n.service.js';
import { SanitizePipe } from './common/pipes/sanitize.pipe.js';
import { Reflector } from '@nestjs/core';

// ─── BullMQ Redis 5.x ogohlantirish — suppress ────────────────────────────
// Redis 5.0.14 (Windows) ishlatilganda BullMQ "highly recommended 6.2.0"
// console.warn chiqaradi. Bu funksional xato emas — faqat tavsiya.
const _origWarn = console.warn;
console.warn = (...args: unknown[]) => {
  if (
    typeof args[0] === 'string' &&
    args[0].includes('highly recommended to use a minimum Redis')
  ) {
    return; // BullMQ Redis version warning — skip
  }
  _origWarn.apply(console, args);
};

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  // ── Production Logger Strategiya ───────────────────────────────────────────
  // Production: faqat error + warn + log (debug/verbose o'chirilgan)
  // Development: to'liq logging (debug ham)
  // Stack trace'lar faqat development'da ko'rsatiladi.
  const isDevEnv = (process.env.APP_ENV || 'development') !== 'production';
  const logLevels: ('error' | 'warn' | 'log' | 'debug' | 'verbose')[] = isDevEnv
    ? ['error', 'warn', 'log', 'debug']
    : ['error', 'warn', 'log'];

  const app = await NestFactory.create(AppModule, {
    logger: logLevels,
  });

  // Graceful Shutdown — OnModuleDestroy lifecycle hook'larini faollashtirish
  app.enableShutdownHooks();

  const configService = app.get(ConfigService);

  // ── Environment Validation — muhim konfiguratsiyalar tekshiruvi ──
  if (configService.get<string>('app.env') === 'production') {
    const requiredEnvVars: Record<string, string | undefined> = {
      JWT_ACCESS_SECRET: configService.get<string>('jwt.accessSecret'),
      JWT_REFRESH_SECRET: configService.get<string>('jwt.refreshSecret'),
      TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
      REDIS_HOST: configService.get<string>('redis.host'),
    };

    const missing = Object.entries(requiredEnvVars)
      .filter(
        ([, value]) =>
          !value ||
          value === 'default_access_secret' ||
          value === 'default_refresh_secret',
      )
      .map(([key]) => key);

    if (missing.length > 0) {
      logger.error(
        `SHUTDOWN: Muhim environment o'zgaruvchilari topilmadi: ${missing.join(', ')}`,
      );
      process.exit(1);
    }
  }

  // ── CDN va CORS kelib chiqishlari ─────────────────────────────────────────
  const CDN_URL =
    process.env.BUNNY_CDN_URL || 'https://yaxshihayot-cdn.b-cdn.net';
  const WEBAPP_URL =
    process.env.TELEGRAM_WEBAPP_URL || 'https://yaxshihayot.uz';
  const ADMIN_DASH_URL =
    process.env.ADMIN_DASHBOARD_URL || 'https://admin.yaxshihayot.uz';
  const isProd = configService.get<string>('app.env') === 'production';

  // Strict whitelist — faqat ruxsat berilgan domenlar.
  // Production: Telegram WebApp domenlar + Admin Dashboard + CDN.
  // Development: localhost portlari + Telegram.
  const allowedOrigins: ReadonlySet<string> = new Set(
    isProd
      ? [
          WEBAPP_URL,
          ADMIN_DASH_URL,
          'https://web.telegram.org',
          'https://a.telegram.org',
          'https://k.telegram.org',
          'https://yaxshihayot.uz',
          'https://www.yaxshihayot.uz',
          CDN_URL,
        ]
      : [
          'http://localhost:3000',
          'http://127.0.0.1:3000',
          'http://localhost:5173',
          'http://localhost:3001',
          'https://web.telegram.org',
          ADMIN_DASH_URL,
          CDN_URL,
        ],
  );

  // ── Helmet — xavfsizlik sarlavhalari ─────────────────────────────────────
  // X-Powered-By: o'chirilgan (server fingerprinting himoyasi)
  // HSTS: HTTPS majburiy (production'da 1 yil, includeSubDomains)
  // CSP: faqat ruxsat berilgan manbalar
  // Referrer-Policy: origin only (ma'lumot oqishini kamaytirish)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: isProd
            ? ["'self'"]
            : ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
          styleSrc: isProd ? ["'self'"] : ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', CDN_URL, 'https:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", 'ws:', 'wss:', CDN_URL],
          mediaSrc: ["'self'", CDN_URL],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'self'", 'https://web.telegram.org'],
          ...(isProd ? { upgradeInsecureRequests: [] } : {}),
        } as any,
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      crossOriginEmbedderPolicy: false,
      // X-Powered-By ni aniq o'chirish (Express fingerprint himoyasi)
      hidePoweredBy: true,
      // HSTS: 1 yil (production) — HTTP → HTTPS redirect majburiy
      hsts: isProd
        ? { maxAge: 31_536_000, includeSubDomains: true, preload: true }
        : false,
      // Referrer-Policy: origin qismi faqat (to'liq URL yuborilmaydi)
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      // X-Frame-Options: Telegram WebApp iframe'dan foydalanadi
      frameguard: { action: 'sameorigin' },
      // X-Content-Type-Options: nosniff (MIME sniffing himoyasi)
      noSniff: true,
    }),
  );

  // Global prefix
  app.setGlobalPrefix('api/v1', {
    exclude: ['metrics', 'webhook/telegram'],
  });

  // ── CORS — Strict Whitelist Policy ─────────────────────────────────────────
  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      // Server-to-server (origin undefined) — faqat non-browser so'rovlar
      if (!origin) return callback(null, true);
      if (allowedOrigins.has(origin)) return callback(null, true);

      // Ruxsatsiz origin — log + reject
      if (isProd) {
        logger.warn(`🚫 CORS rejected: origin="${origin}"`);
      }
      callback(new Error(`CORS policy: origin '${origin}' is not allowed`));
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'PUT', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Language',
      'X-Requested-With',
    ],
    exposedHeaders: ['Content-Language'],
    credentials: true,
    maxAge: isProd ? 86_400 : 3_600, // Prod: 24h, Dev: 1h preflight kesh
  });

  // Global validation + sanitization pipeline
  // Tartib: SanitizePipe (XSS tozalash) → ValidationPipe (class-validator tekshiruv)
  app.useGlobalPipes(
    new SanitizePipe(),
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
      stopAtFirstError: false,
    }),
  );

  // Global xatolik filtri (i18n bilan)
  app.useGlobalFilters(new GlobalExceptionFilter(app.get(I18nService)));

  // Global javob transformatori
  // 300K CCU: 2 ta interceptor (oldingi 4 tadan kamaytildi)
  // Metrics → UnifiedResponse (Transform + TWA + Minify bitta pipe'da)
  app.useGlobalInterceptors(
    new HttpMetricsInterceptor(app.get(MetricsService)),
    new UnifiedResponseInterceptor(app.get(Reflector)),
  );

  // Swagger hujjatlari — faqat development/staging muhitda
  // Production'da Swagger to'liq o'chiriladi (attack surface kamaytirish)
  if (!isProd) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Yaxshi Hayot - Stadium Booking API')
      .setDescription(
        `## ⚽ Stadion Online Bron Qilish Platformasi API

Bu API quyidagi imkoniyatlarni taqdim etadi:

### 🔐 Autentifikatsiya (Telegram WebApp)
- **Telegram Mini App** — initData HMAC-SHA256 validatsiya
- **Avtomatik ro'yxatdan o'tish** — Telegram ID bo'yicha user sync
- **JWT tokenlar** — access + refresh tokenlar

### 👤 Foydalanuvchilar
- Profil boshqaruvi va Telegram username sync

### 🏟️ Stadionlar
- Stadion yaratish, tahrirlash, o'chirish va qidirish
- Shahar va tuman bo'yicha filtrlash

### 📅 Bron qilish
- Vaqt oynalari boshqaruvi (stadion egasi)
- Real-time band qilish (pessimistic locking)

### 💬 Izohlar va ⭐ Baholar
- Stadionlarga izoh va 1-5 yulduz baho

### 🔍 Qidiruv
- Foydalanuvchilar va stadionlarni qidirish

### 🛡️ Admin Panel
- Foydalanuvchilar, stadionlar, izohlarni boshqarish
- Statistika: kunlik, oylik, yillik

### Rollar
- **user** — Oddiy foydalanuvchi
- **admin** — Administrator
- **superadmin** — Super administrator (barcha huquqlar)
`,
      )
      .setVersion('2.0')
      .setContact(
        'Yaxshi Hayot',
        'https://yaxshihayot.uz',
        'abdujabborsharobiddinov5@gmail.com',
      )
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          name: 'Authorization',
          description: 'Access tokenni kiriting',
          in: 'header',
        },
        'access-token',
      )
      .addTag(
        'Auth - Telegram Autentifikatsiya',
        'Telegram WebApp initData HMAC-SHA256 validatsiya, JWT tokenlar, refresh, logout',
      )
      .addTag(
        'Users - Foydalanuvchilar',
        'Profil boshqaruvi va username tizimi',
      )
      .addTag('Stadiums - Stadionlar', 'Stadionlar CRUD va qidirish')
      .addTag(
        'Bookings & Time Slots - Bron va Vaqt',
        'Vaqt oynalari va bron boshqaruvi',
      )
      .addTag('Comments - Izohlar', 'Stadionlarga izohlar')
      .addTag('Ratings - Baholar', 'Stadionlarga 1-5 yulduz baholar')
      .addTag('Search - Qidiruv', 'Foydalanuvchilar va stadionlarni qidirish')
      .addTag(
        'Admin - Boshqaruv paneli',
        'Foydalanuvchilar, stadionlar va statistikani boshqarish',
      )
      .addTag(
        'Admin - AI Moderatsiya',
        'AI orqali xabar moderatsiyasi: approve, edit, reject',
      )
      .addTag(
        'Superadmin - Statistika va Admin Boshqaruvi',
        "Real-time statistika, admin yaratish/yangilash/yoqish-o'chirish (FAQAT Superadmin)",
      )
      .addTag(
        'Favorites - Sevimlilar',
        "Stadionlarni sevimlilarga qo'shish, olib tashlash, toggle, ro'yxat",
      )
      .addTag(
        'Settings - Sozlamalar',
        'Til, tema, bildirishnoma sozlamalari va sessiyalar boshqaruvi',
      )
      .addTag(
        'Storage - Fayl yuklash',
        'Bunny.net CDN orqali rasm yuklash: stadion galereyasi (WebP, max 20 ta), foydalanuvchi avatari (512px). Sharp optimizatsiya.',
      )
      .addTag(
        'App Config - TWA Sozlamalari',
        'Telegram WebApp uchun markaziy konfiguratsiya: maintenance mode, feature flags, support info, tillar, konstantalar',
      )
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
        docExpansion: 'list',
        filter: true,
        showRequestDuration: true,
        tagsSorter: 'alpha',
      },
      customSiteTitle: 'Yaxshi Hayot API',
    });
  } // end Swagger (development only)

  const port = configService.get<number>('app.port') || 3000;
  await app.listen(port);

  logger.log(`🚀 Ilova ishga tushdi: http://localhost:${port}`);
  logger.log(`🌐 API bazasi: http://localhost:${port}/api/v1`);

  if (!isProd) {
    logger.log(`📖 Swagger hujjatlar: http://localhost:${port}/api/docs`);
  }

  logger.log(`📊 Prometheus: http://localhost:${port}/metrics`);
  logger.log(`🔒 CORS: ${allowedOrigins.size} ta ruxsat berilgan origin`);
  logger.log(`🛡️ Throttle: short=10/10s, medium=60/60s (per-user)`);
  logger.log(`🛑 Graceful shutdown: SIGTERM/SIGINT`);
}

void bootstrap();
