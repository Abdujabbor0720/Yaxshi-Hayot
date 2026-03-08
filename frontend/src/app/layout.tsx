/**
 * ================================================================
 * YAXSHI HAYOT — Root Layout (Server Component)
 * ================================================================
 * - Geist font (next/font) — zero layout shift
 * - TWA viewport meta — fixed, non-scrollable
 * - TelegramProvider → QueryProvider → AuthProvider chain
 * ================================================================
 */

import type { Metadata, Viewport } from 'next';
import { Geist } from 'next/font/google';
import './globals.css';
import { TelegramProvider } from '@/components/providers/telegram-provider';
import { QueryProvider } from '@/components/providers/query-provider';
import { AuthProvider } from '@/components/providers/auth-provider';

// ================================================================
// FONT — Geist (Inter successor, Vercel optimized)
// ================================================================

const geistSans = Geist({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-geist-sans',
  display: 'swap',
  preload: true,
});

// ================================================================
// METADATA — SEO + TWA
// ================================================================

export const metadata: Metadata = {
  title: {
    default: 'Yaxshi Hayot — Stadion Bron Qilish',
    template: '%s | Yaxshi Hayot',
  },
  description:
    "O'zbekistondagi eng yaxshi stadionlarni qidiring va band qiling. Telegram Mini App orqali qulay bron qilish.",
  applicationName: 'Yaxshi Hayot',
  manifest: '/manifest.json',
  metadataBase: new URL('https://app.yaxshihayot.uz'),
  openGraph: {
    type: 'website',
    locale: 'uz_UZ',
    siteName: 'Yaxshi Hayot',
    title: 'Yaxshi Hayot — Stadion Bron Qilish',
    description:
      "O'zbekistondagi eng yaxshi stadionlarni qidiring va band qiling. Telegram Mini App orqali qulay bron qilish.",
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'Yaxshi Hayot — Stadion Bron Qilish',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Yaxshi Hayot — Stadion Bron Qilish',
    description:
      "O'zbekistondagi eng yaxshi stadionlarni qidiring va band qiling.",
    images: ['/og-image.png'],
  },
  robots: {
    index: false, // TWA — not indexable
    follow: false,
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Yaxshi Hayot',
  },
  other: {
    'mobile-web-app-capable': 'yes',
  },
};

// ================================================================
// VIEWPORT — TWA Native Feel
// ================================================================

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#0a0a0f',
};

// ================================================================
// ROOT LAYOUT
// ================================================================

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="uz" className={geistSans.variable} suppressHydrationWarning>
      <head>
        {/* Telegram WebApp script — must load before React hydration */}
        <script
          src="https://telegram.org/js/telegram-web-app.js"
          defer
        />
      </head>
      <body className="font-sans antialiased">
        {/* Skip to main content — keyboard/screen reader accessibility */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          Asosiy kontentga o&apos;tish
        </a>
        <TelegramProvider>
          <QueryProvider>
            <AuthProvider>{children}</AuthProvider>
          </QueryProvider>
        </TelegramProvider>
      </body>
    </html>
  );
}
