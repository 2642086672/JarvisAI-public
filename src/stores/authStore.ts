import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import {
  authClient,
  AuthError,
  type AuthUser,
  type LoginInput,
  type RegisterInput,
} from '@/services/auth/authClient';
import { logger } from '@/utils/logger';

/**
 * 账户状态。
 *
 * - 未登录时 user = null，设置页头像位显示「未登录」，不伪造用户名或 ID；
 * - accessToken 只保存在 SecureStore（iOS Keychain），不进入 zustand 持久化层；
 * - 所有错误只记录错误码，不记录密码、邮箱或 token。
 */

const TOKEN_KEY = 'jarvis.auth.accessToken';
const REFRESH_KEY = 'jarvis.auth.refreshToken';

type AuthStatus = 'idle' | 'loading' | 'signedIn' | 'signedOut';

type AuthState = {
  status: AuthStatus;
  user: AuthUser | null;
  /** 最近一次操作的用户可读错误；无错误为 null。 */
  error: string | null;
  hydrate: () => Promise<void>;
  register: (input: RegisterInput) => Promise<boolean>;
  login: (input: LoginInput) => Promise<boolean>;
  logout: () => Promise<void>;
  clearError: () => void;
};

function describe(error: unknown): string {
  if (error instanceof AuthError) {
    return error.message;
  }
  return '操作失败，请稍后重试。';
}

async function saveTokens(accessToken: string, refreshToken: string | null) {
  await SecureStore.setItemAsync(TOKEN_KEY, accessToken);
  if (refreshToken !== null) {
    await SecureStore.setItemAsync(REFRESH_KEY, refreshToken);
  }
}

/** 读取当前 accessToken（仅供服务调用，界面不得展示）。 */
export async function getAccessToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
}

async function clearTokens() {
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
  await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => undefined);
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'idle',
  user: null,
  error: null,

  hydrate: async () => {
    if (get().status !== 'idle') {
      return;
    }
    try {
      const token = await SecureStore.getItemAsync(TOKEN_KEY);
      if (token === null) {
        set({ status: 'signedOut', user: null });
        return;
      }
      const user = await authClient.me(token);
      set({ status: 'signedIn', user });
    } catch (error) {
      logger.warn('Auth hydrate failed', {
        code: error instanceof AuthError ? error.code : 'UNKNOWN',
      });
      await clearTokens();
      set({ status: 'signedOut', user: null });
    }
  },

  register: async (input) => {
    set({ status: 'loading', error: null });
    try {
      const session = await authClient.register(input);
      await saveTokens(session.accessToken, session.refreshToken);
      set({ status: 'signedIn', user: session.user });
      return true;
    } catch (error) {
      set({ status: 'signedOut', error: describe(error) });
      return false;
    }
  },

  login: async (input) => {
    set({ status: 'loading', error: null });
    try {
      const session = await authClient.login(input);
      await saveTokens(session.accessToken, session.refreshToken);
      set({ status: 'signedIn', user: session.user });
      return true;
    } catch (error) {
      set({ status: 'signedOut', error: describe(error) });
      return false;
    }
  },

  logout: async () => {
    const refresh = await SecureStore.getItemAsync(REFRESH_KEY).catch(() => null);
    try {
      await authClient.logout(refresh);
    } catch (error) {
      logger.warn('Auth logout remote failed', {
        code: error instanceof AuthError ? error.code : 'UNKNOWN',
      });
    }
    await clearTokens();
    set({ status: 'signedOut', user: null, error: null });
  },

  clearError: () => set({ error: null }),
}));
