/**
 * ================================================================
 * SEARCH PAGE — Stadium Discovery
 * ================================================================
 */

import type { Metadata } from 'next';
import { AppShell } from '@/components/layout/app-shell';
import { SearchScreen } from '@/components/screens/search-screen';

export const metadata: Metadata = {
  title: 'Qidirish',
  description: "Nomi, joylashuvi yoki turi bo'yicha stadion qidiring.",
};

export default function SearchPage() {
  return (
    <AppShell>
      <SearchScreen />
    </AppShell>
  );
}
