import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // ================================================================
  // PERFORMANCE — Maximum Lighthouse Score
  // ================================================================
  reactStrictMode: true,
  poweredByHeader: false,

  // Image optimization — stadion rasmlari uchun
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.bunny.net',
      },
      {
        protocol: 'https',
        hostname: 'cdn.yaxshihayot.uz',
      },
      {
        protocol: 'https',
        hostname: 'yaxshihayot.uz',
      },
    ],
  },

  // ================================================================
  // HEADERS — TWA Security + Performance
  // ================================================================
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Telegram WebApp iframe ichida ochilishi uchun
          {
            key: 'X-Frame-Options',
            value: 'ALLOWALL',
          },
          // CSP — Telegram WebApp uchun
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://telegram.org",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: https: blob: https://cdn.yaxshihayot.uz",
              "font-src 'self' data:",
              "connect-src 'self' https://api.yaxshihayot.uz wss://api.yaxshihayot.uz https://telegram.org https://cdn.yaxshihayot.uz",
              "frame-ancestors 'self' https://web.telegram.org https://t.me",
            ].join('; '),
          },
        ],
      },
      // Static assets — aggressive caching
      {
        source: '/_next/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
    ];
  },

  // ================================================================
  // EXPERIMENTAL — Optimized Imports
  // ================================================================
  experimental: {
    optimizePackageImports: [
      'framer-motion',
      '@tanstack/react-query',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-toast',
      '@radix-ui/react-tooltip',
    ],
  },
};

export default nextConfig;
