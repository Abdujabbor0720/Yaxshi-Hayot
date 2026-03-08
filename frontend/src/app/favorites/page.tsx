/**
 * ================================================================
 * FAVORITES PAGE — Saved Stadiums
 * ================================================================
 */

import type { Metadata } from 'next';
import { AppShell } from '@/components/layout/app-shell';
import { FavoritesScreen } from '@/components/screens/favorites-screen';

export const metadata: Metadata = {
  title: 'Sevimlilar',
  description: "Saqlangan sevimli stadionlaringiz.",
};

export default function FavoritesPage() {
  return (
    <AppShell>
      <FavoritesScreen />
    </AppShell>
  );
}
