/**
 * ================================================================
 * AUTH API ROUTE — POST /api/auth/telegram
 * ================================================================
 *
 * Secure auth proxy:
 * 1. Receives initData from client
 * 2. Forwards to NestJS /api/v1/auth/telegram-sync
 * 3. Sets accessToken + refreshToken as httpOnly secure cookies
 * 4. Returns sanitized user data (no tokens exposed to JS)
 *
 * Security:
 * - Tokens NEVER reach client JS (httpOnly + secure + sameSite)
 * - CSRF-safe (sameSite: strict on refresh cookie)
 * - Short-lived access token (1h), rotated refresh (7d)
 * ================================================================
 */

import { NextRequest, NextResponse } from 'next/server';
import type {
  TelegramSyncResponse,
  SetTokenResponse,
  AuthErrorResponse,
} from '@/lib/auth-types';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'https://api.yaxshihayot.uz';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { initData } = body;

    if (!initData || typeof initData !== 'string') {
      return NextResponse.json<AuthErrorResponse>(
        { error: 'Missing initData' },
        { status: 400 },
      );
    }

    // ---- Forward to NestJS backend ----
    const backendResponse = await fetch(
      `${API_BASE_URL}/api/v1/auth/telegram-sync`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData }),
      },
    );

    if (!backendResponse.ok) {
      const errorData = await backendResponse.json().catch(() => ({
        message: 'Authentication failed',
      }));
      return NextResponse.json<AuthErrorResponse>(
        { error: errorData.message || 'Authentication failed' },
        { status: backendResponse.status },
      );
    }

    const data: TelegramSyncResponse = await backendResponse.json();

    // ---- Set httpOnly cookies ----
    const response = NextResponse.json<SetTokenResponse>({
      user: data.user,
      isNewUser: data.isNewUser,
    });

    // Access token — short-lived, httpOnly
    response.cookies.set('access_token', data.accessToken, {
      httpOnly: true,
      secure: IS_PRODUCTION,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60, // 1 hour
    });

    // Refresh token — long-lived, httpOnly, strict sameSite
    response.cookies.set('refresh_token', data.refreshToken, {
      httpOnly: true,
      secure: IS_PRODUCTION,
      sameSite: 'strict',
      path: '/api/auth',
      maxAge: 7 * 24 * 60 * 60, // 7 days
    });

    return response;
  } catch {
    return NextResponse.json<AuthErrorResponse>(
      { error: 'Internal authentication error' },
      { status: 500 },
    );
  }
}
