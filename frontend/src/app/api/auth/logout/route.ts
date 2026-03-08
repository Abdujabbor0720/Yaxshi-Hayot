/**
 * ================================================================
 * AUTH LOGOUT API ROUTE — POST /api/auth/logout
 * ================================================================
 *
 * 1. Reads refresh_token from httpOnly cookie
 * 2. Notifies NestJS backend to revoke token
 * 3. Clears all auth cookies
 * ================================================================
 */

import { NextRequest, NextResponse } from 'next/server';
import type { AuthErrorResponse } from '@/lib/auth-types';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'https://api.yaxshihayot.uz';

export async function POST(request: NextRequest) {
  try {
    const refreshToken = request.cookies.get('refresh_token')?.value;
    const accessToken = request.cookies.get('access_token')?.value;

    // Tell backend to revoke the refresh token
    if (refreshToken) {
      await fetch(`${API_BASE_URL}/api/v1/auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ refreshToken }),
      }).catch(() => {
        // Best-effort — even if backend fails, clear cookies
      });
    }

    // ---- Clear cookies ----
    const response = NextResponse.json({ success: true });
    response.cookies.delete('access_token');
    response.cookies.delete('refresh_token');

    return response;
  } catch {
    const response = NextResponse.json<AuthErrorResponse>(
      { error: 'Logout failed' },
      { status: 500 },
    );
    // Clear cookies even on error
    response.cookies.delete('access_token');
    response.cookies.delete('refresh_token');
    return response;
  }
}
