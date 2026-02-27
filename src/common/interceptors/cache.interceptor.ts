import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Inject,
  Logger,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Observable, of } from 'rxjs';
import { tap } from 'rxjs/operators';
import { Request } from 'express';

/**
 * Maxsus HTTP kesh interceptor.
 * GET so'rovlarini URL + query parametrlari asosida keshlaydi.
 * TTL (sekundlarda) konstruktorda beriladi.
 */
@Injectable()
export class HttpCacheInterceptor implements NestInterceptor {
  private readonly logger = new Logger(HttpCacheInterceptor.name);

  constructor(
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
    private readonly ttlSeconds: number = 60,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const request = context.switchToHttp().getRequest<Request>();

    // Faqat GET so'rovlarini keshlash
    if (request.method !== 'GET') {
      return next.handle();
    }

    const cacheKey = `http:${request.originalUrl}`;

    try {
      const cachedResponse = await this.cacheManager.get(cacheKey);
      if (cachedResponse) {
        this.logger.debug(`Keshdan qaytarildi: ${cacheKey}`);
        return of(cachedResponse);
      }
    } catch {
      // Kesh xatosi — davom etish
    }

    return next.handle().pipe(
      tap(async (response) => {
        try {
          await this.cacheManager.set(cacheKey, response, this.ttlSeconds * 1000);
        } catch {
          // Kesh saqlash xatosi — e'tiborsiz qoldirish
        }
      }),
    );
  }
}
