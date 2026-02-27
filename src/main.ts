import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import { TransformInterceptor } from './common/interceptors/transform.interceptor.js';
import { HttpMetricsInterceptor } from './common/interceptors/http-metrics.interceptor.js';
import { MetricsService } from './common/metrics/metrics.service.js';
import { RedisWsAdapter } from './chat/adapters/redis-ws.adapter.js';

// ─── BullMQ Redis 5.x ogohlantirish — suppress ────────────────────────────
// Redis 5.0.14 (Windows) ishlatilganda BullMQ "highly recommended 6.2.0"
// console.warn chiqaradi. Bu funksional xato emas — faqat tavsiya.
const _origWarn = console.warn;
console.warn = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && args[0].includes('highly recommended to use a minimum Redis')) {
    return; // BullMQ Redis version warning — skip
  }
  _origWarn.apply(console, args);
};

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log', 'debug'],
  });

  // Graceful Shutdown — OnModuleDestroy lifecycle hook'larini faollashtirish
  app.enableShutdownHooks();

  const configService = app.get(ConfigService);

  // Xavfsizlik: Helmet HTTP sarlavhalarini himoya qiladi
  app.use(helmet());

  // Global prefix
  app.setGlobalPrefix('api/v1', {
    exclude: ['metrics'],
  });

  // CORS - yaxshilangan sozlamalar
  app.enableCors({
    origin: configService.get<string>('app.env') === 'production'
      ? ['https://yaxshihayot.uz', 'https://www.yaxshihayot.uz']
      : '*',
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'PUT', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    credentials: true,
    maxAge: 86400, // 24 soat preflight kesh
  });

  // Global validation pipe - kiritilgan ma'lumotlarni tekshirish
  app.useGlobalPipes(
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

  // Global xatolik filtri
  app.useGlobalFilters(new GlobalExceptionFilter());

  // Global javob transformatori
  app.useGlobalInterceptors(
    new HttpMetricsInterceptor(app.get(MetricsService)),
    new TransformInterceptor(),
  );

  // Swagger hujjatlari
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Yaxshi Hayot - Stadium Booking API')
    .setDescription(
      `## ⚽ Stadion Online Bron Qilish Platformasi API

Bu API quyidagi imkoniyatlarni taqdim etadi:

### 🔐 Autentifikatsiya
- **Ro'yxatdan o'tish** — Email va parol bilan hisob yaratish
- **Tizimga kirish** — JWT access + refresh tokenlar
- **Email tasdiqlash** — OTP orqali email tasdiqlash
- **Parol tiklash** — Email orqali parolni tiklash

### 👤 Foydalanuvchilar
- Profil boshqaruvi va Telegram-uslubidagi username tizimi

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
    .setContact('Yaxshi Hayot', 'https://yaxshihayot.uz', 'abdujabborsharobiddinov5@gmail.com')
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
    .addTag('Auth - Autentifikatsiya', 'Ro\'yxatdan o\'tish, tizimga kirish, email tasdiqlash, parol tiklash, Google OAuth2, Apple Sign In (ES256)')
    .addTag('Users - Foydalanuvchilar', 'Profil boshqaruvi va username tizimi')
    .addTag('Stadiums - Stadionlar', 'Stadionlar CRUD va qidirish')
    .addTag('Bookings & Time Slots - Bron va Vaqt', 'Vaqt oynalari va bron boshqaruvi')
    .addTag('Comments - Izohlar', 'Stadionlarga izohlar')
    .addTag('Ratings - Baholar', 'Stadionlarga 1-5 yulduz baholar')
    .addTag('Search - Qidiruv', 'Foydalanuvchilar va stadionlarni qidirish')
    .addTag('Admin - Boshqaruv paneli', 'Foydalanuvchilar, stadionlar va statistikani boshqarish')
    .addTag('Admin - AI Moderatsiya', 'AI orqali xabar moderatsiyasi: approve, edit, reject')
    .addTag('Superadmin - Statistika va Admin Boshqaruvi', 'Real-time statistika, admin yaratish/yangilash/yoqish-o\'chirish (FAQAT Superadmin)')
    .addTag('Favorites - Sevimlilar', 'Stadionlarni sevimlilarga qo\'shish, olib tashlash, toggle, ro\'yxat')
    .addTag('Settings - Sozlamalar', 'Til, tema, bildirishnoma sozlamalari va sessiyalar boshqaruvi')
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

  // WebSocket adapter — ws + Redis Pub/Sub (gorizontal masshtablash)
  const wsAdapter = new RedisWsAdapter(app);
  app.useWebSocketAdapter(wsAdapter);

  // Graceful shutdown — adapter.dispose() ni to'g'ri chaqirish
  // enableShutdownHooks() yuqorida allaqachon chaqirilgan.
  // SIGTERM/SIGINT signallarida NestJS avval OnModuleDestroy hook'larini,
  // keyin adapter.dispose() ni chaqiradi. Qo'shimcha process listener
  // qo'shish shart emas — NestJS v11 buni o'zi boshqaradi.

  const port = configService.get<number>('app.port') || 3000;
  await app.listen(port);

  logger.log(`🚀 Ilova ishga tushdi: http://localhost:${port}`);
  logger.log(`📖 Swagger hujjatlar: http://localhost:${port}/api/docs`);
  logger.log(`🌐 API bazasi: http://localhost:${port}/api/v1`);
  logger.log(`🔌 WebSocket: ws://localhost:${port}?token=JWT`);
  logger.log(`📊 Prometheus: http://localhost:${port}/metrics`);
  logger.log(`🛑 Graceful shutdown: SIGTERM/SIGINT → adapter.dispose() → batch close`);
}

bootstrap();
