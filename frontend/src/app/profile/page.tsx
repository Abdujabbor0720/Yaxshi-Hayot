/**
 * ================================================================
 * PROFILE PAGE — User Settings & Info
 * ================================================================
 */

import type { Metadata } from 'next';
import { AppShell } from '@/components/layout/app-shell';
import { ProfileScreen } from '@/components/screens/profile-screen';

export const metadata: Metadata = {
  title: 'Profil',
  description: "Profilingiz, statistika va sozlamalar.",
};

export default function ProfilePage() {
  return (
    <AppShell>
      <ProfileScreen />
    </AppShell>
  );
}
