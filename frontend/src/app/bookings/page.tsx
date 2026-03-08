/**
 * ================================================================
 * BOOKINGS PAGE — User Reservations
 * ================================================================
 */

import type { Metadata } from 'next';
import { AppShell } from '@/components/layout/app-shell';
import { BookingsScreen } from '@/components/screens/bookings-screen';

export const metadata: Metadata = {
  title: 'Bronlarim',
  description: "Barcha bronlaringizni boshqaring — aktiv, yakunlangan va bekor qilingan.",
};

export default function BookingsPage() {
  return (
    <AppShell>
      <BookingsScreen />
    </AppShell>
  );
}
