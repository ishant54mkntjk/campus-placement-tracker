import { create } from 'zustand';
import { saveCachedUser } from '@/offline/sqlite-store';
import {
  fetchMobileMe,
  logoutMobile,
  type MobileAuthUser,
} from '@/services/auth-api';
import {
  clearMobileSessionTokens,
  loadMobileSessionTokens,
  saveMobileSessionTokens,
  type MobileSessionTokens,
} from '@/services/secure-session';

interface AuthState {
  user: MobileAuthUser | null;
  status: 'idle' | 'loading' | 'authenticated' | 'unauthenticated';
  hydrateSession: () => Promise<void>;
  signInWithTokens: (
    tokens: MobileSessionTokens,
    user: MobileAuthUser,
  ) => Promise<void>;
  setUser: (user: MobileAuthUser) => void;
  signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  status: 'idle',

  hydrateSession: async () => {
    set({ status: 'loading' });
    try {
      const tokens = await loadMobileSessionTokens();
      if (!tokens) {
        set({ user: null, status: 'unauthenticated' });
        return;
      }
      const { user } = await fetchMobileMe(tokens.accessToken);
      await saveCachedUser(user).catch(() => {});
      set({ user, status: 'authenticated' });
    } catch {
      await clearMobileSessionTokens();
      set({ user: null, status: 'unauthenticated' });
    }
  },

  signInWithTokens: async (tokens, user) => {
    await saveMobileSessionTokens(tokens);
    await saveCachedUser(user).catch(() => {});
    set({ user, status: 'authenticated' });
  },

  setUser: (user) => {
    set({ user });
  },

  signOut: async () => {
    try {
      const tokens = await loadMobileSessionTokens();
      if (tokens) {
        await logoutMobile(tokens.accessToken, tokens.refreshToken);
      }
    } finally {
      await clearMobileSessionTokens();
      set({ user: null, status: 'unauthenticated' });
    }
  },
}));
