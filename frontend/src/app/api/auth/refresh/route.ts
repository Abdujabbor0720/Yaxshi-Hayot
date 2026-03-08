/**
 * ================================================================
 * AUTH REFRESH API ROUTE — POST /api/auth/refresh
 * ================================================================
 *
 * Token refresh flow:
 * 1. Reads refresh_token from httpOnly cookie
 * 2. Sends to NestJS /api/v1/auth/refresh
 * 3. Sets NEW rotated tokens as cookies
 * 4. Returns updated user data
 *
 * Called automatically by the API client on 401 responses.
 * ================================================================
 */

import { NextRequest, NextResponse } from 'next/server';
import type {
  RefreshResponse,
  SetTokenResponse,
  AuthErrorResponse,
} from '@/lib/auth-types';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'https://api.yaxshihayot.uz';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

export async function POST(request: NextRequest) {
  try {
    const refreshToken = request.cookies.get('refresh_token')?.value;

    if (!refreshToken) {
      return NextResponse.json<AuthErrorResponse>(
        { error: 'No refresh token' },
        { status: 401 },
      );
    }

    // ---- Forward to NestJS backend ----
    const backendResponse = await fetch(
      `${API_BASE_URL}/api/v1/auth/refresh`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      },
    );

    if (!backendResponse.ok) {
      // Refresh failed — clear cookies
      const response = NextResponse.json<AuthErrorResponse>(
        { error: 'Session expired' },
        { status: 401 },
      );
      response.cookies.delete('access_token');
      response.cookies.delete('refresh_token');
      return response;
    }

    const data: RefreshResponse = await backendResponse.json();

    // ---- Set rotated cookies ----
    const response = NextResponse.json<SetTokenResponse>({
      user: data.user,
    });

    response.cookies.set('access_token', data.accessToken, {
      httpOnly: true,
      secure: IS_PRODUCTION,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60,
    });

    response.cookies.set('refresh_token', data.refreshToken, {
      httpOnly: true,
      secure: IS_PRODUCTION,
      sameSite: 'strict',
      path: '/api/auth',
      maxAge: 7 * 24 * 60 * 60,
    });

    return response;
  } catch {
    return NextResponse.json<AuthErrorResponse>(
      { error: 'Refresh failed' },
      { status: 500 },
    );
  }
}
