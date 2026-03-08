/**
 * ================================================================
 * YAXSHI HAYOT — Home Page (Server Component)
 * ================================================================
 * Static shell rendered on server — zero client JS for this shell.
 * Dynamic content loaded via client components inside.
 * ================================================================
 */

import type { Metadata } from 'next';
import { AppShell } from '@/components/layout/app-shell';
import { HomeScreen } from '@/components/screens/home-screen';

export const metadata: Metadata = {
  title: 'Bosh sahifa',
  description: "Stadionlarni toping, vaqt tanlang va bir zumda bron qiling.",
};

export default function HomePage() {
  return (
    <AppShell>
      <HomeScreen />
    </AppShell>
  );
}
