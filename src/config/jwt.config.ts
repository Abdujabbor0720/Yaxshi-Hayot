import { registerAs } from '@nestjs/config';

export default registerAs('jwt', () => {
  const env = process.env.APP_ENV || 'development';
  const isProd = env === 'production';

  // ── Production: Secret'lar MAJBURIY — fallback yo'q ──────────────────
  const accessSecret = process.env.JWT_ACCESS_SECRET;
  const refreshSecret = process.env.JWT_REFRESH_SECRET;

  if (isProd && (!accessSecret || !refreshSecret)) {
    throw new Error(
      'FATAL: JWT_ACCESS_SECRET va JWT_REFRESH_SECRET production uchun MAJBURIY!',
    );
  }

  return {
    accessSecret: accessSecret || 'dev_only_access_secret_DO_NOT_USE_IN_PROD',
    refreshSecret:
      refreshSecret || 'dev_only_refresh_secret_DO_NOT_USE_IN_PROD',
    // Access token: 1 soat (max) — JWT Leakage minimallashtirilgan
    accessExpiresIn:
      process.env.JWT_ACCESS_EXPIRES_IN || (isProd ? '1h' : '1h'),
    // Refresh token: 7 kun (rotation bilan)
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  };
});
