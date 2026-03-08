/**
 * ================================================================
 * APP STORE — Global State Management (Zustand)
 * ================================================================
 * 
 * Lightweight, type-safe global state.
 * No boilerplate, no providers needed.
 * 
 * Usage:
 *   const user = useAppStore((s) => s.user);
 *   const setUser = useAppStore((s) => s.setUser);
 * ================================================================
 */

import { create } from 'zustand';

// ================================================================
// TYPES
// ================================================================

export interface User {
  id: string;
  telegramId: number;
  firstName: string;
  lastName?: string;
  username?: string;
  phone?: string;
  role: 'user' | 'admin' | 'superadmin';
}

export interface AppState {
  // ---- Auth ----
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;

  // ---- UI ----
  isLoading: boolean;
  activeTab: string;

  // ---- Actions ----
  setUser: (user: User | null) => void;
  setAccessToken: (token: string | null) => void;
  setLoading: (loading: boolean) => void;
  setActiveTab: (tab: string) => void;
  logout: () => void;
}

// ================================================================
// STORE
// ================================================================

export const useAppStore = create<AppState>()((set) => ({
  // ---- Initial State ----
  user: null,
  accessToken: null,
  isAuthenticated: false,
  isLoading: false,
  activeTab: '/',

  // ---- Auth Actions ----
  setUser: (user) =>
    set({
      user,
      isAuthenticated: !!user,
    }),

  setAccessToken: (accessToken) =>
    set({ accessToken }),

  setLoading: (isLoading) =>
    set({ isLoading }),

  setActiveTab: (activeTab) =>
    set({ activeTab }),

  logout: () =>
    set({
      user: null,
      accessToken: null,
      isAuthenticated: false,
    }),
}));
