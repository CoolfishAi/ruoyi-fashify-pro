import { create } from 'zustand';
import { postAdminApiSystemAuthLogout, unwrapApi } from '@/api';

export interface AuthUserProfile {
  id: number;
  username: string;
  nickname: string;
  avatar: string;
  deptId: number;
  tenantId: number;
  isPlatformAdmin: boolean;
}

export interface AuthState {
  accessToken: string;
  refreshToken: string;
  expiresTime: number;
  tenantId: string;
  user: AuthUserProfile | null;
  authenticating: boolean;
  setTenantId: (nextTenantId: string | number) => void;
  setTokens: (payload: { accessToken: string; refreshToken: string; expiresTime: number }) => void;
  setAuthenticating: (val: boolean) => void;
  setUser: (profile: AuthUserProfile) => void;
  clearLocalState: () => void;
  logout: () => Promise<void>;
  getDisplayName: () => string;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') || '' : '',
  refreshToken: typeof localStorage !== 'undefined' ? localStorage.getItem('refreshToken') || '' : '',
  expiresTime: typeof localStorage !== 'undefined' ? Number(localStorage.getItem('expiresTime') || 0) : 0,
  tenantId: typeof localStorage !== 'undefined' ? localStorage.getItem('tenantId') || '1' : '1',
  user: null,
  authenticating: false,

  setTenantId: (nextTenantId) => {
    const value = String(nextTenantId);
    localStorage.setItem('tenantId', value);
    set({ tenantId: value });
  },

  setTokens: (payload) => {
    localStorage.setItem('accessToken', payload.accessToken);
    localStorage.setItem('refreshToken', payload.refreshToken);
    localStorage.setItem('expiresTime', String(payload.expiresTime));
    set({
      accessToken: payload.accessToken,
      refreshToken: payload.refreshToken,
      expiresTime: payload.expiresTime,
    });
  },

  setAuthenticating: (val) => {
    set({ authenticating: val });
  },

  setUser: (profile) => {
    set({ user: profile });
  },

  clearLocalState: () => {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('expiresTime');
    localStorage.removeItem('username');
    set({
      accessToken: '',
      refreshToken: '',
      expiresTime: 0,
      user: null,
      authenticating: false,
    });
  },

  logout: async () => {
    const rt = localStorage.getItem('refreshToken') || get().refreshToken;
    const at = localStorage.getItem('accessToken') || get().accessToken;
    try {
      if (at || rt) {
        await unwrapApi(postAdminApiSystemAuthLogout(rt ? { refreshToken: rt } : {}));
      }
    } catch {
      // proceed with local cleanup even if token already expired
    } finally {
      get().clearLocalState();
    }
  },

  getDisplayName: () => {
    const u = get().user;
    return u?.nickname || u?.username || '用户';
  },
}));
