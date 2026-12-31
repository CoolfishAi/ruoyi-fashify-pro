import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { postAdminApiSystemAuthLogout } from '@/api';

export interface AuthUserProfile {
  id: number;
  username: string;
  nickname: string;
  avatar: string;
  deptId: number;
  tenantId: number;
  isPlatformAdmin: boolean;
}

export const useAuthStore = defineStore('auth', () => {
  const accessToken = ref(localStorage.getItem('accessToken') || '');
  const refreshToken = ref(localStorage.getItem('refreshToken') || '');
  const expiresTime = ref(Number(localStorage.getItem('expiresTime') || 0));
  const tenantId = ref(localStorage.getItem('tenantId') || '1');
  const user = ref<AuthUserProfile | null>(null);

  const isLoggedIn = computed(() => Boolean(accessToken.value));
  const displayName = computed(() => user.value?.nickname || user.value?.username || '用户');

  function setTenantId(nextTenantId: string | number) {
    tenantId.value = String(nextTenantId);
    localStorage.setItem('tenantId', tenantId.value);
  }

  function setTokens(payload: { accessToken: string; refreshToken: string; expiresTime: number }) {
    accessToken.value = payload.accessToken;
    refreshToken.value = payload.refreshToken;
    expiresTime.value = payload.expiresTime;
    localStorage.setItem('accessToken', payload.accessToken);
    localStorage.setItem('refreshToken', payload.refreshToken);
    localStorage.setItem('expiresTime', String(payload.expiresTime));
  }

  function setUser(profile: AuthUserProfile) {
    user.value = profile;
  }

  function clearLocalState() {
    accessToken.value = '';
    refreshToken.value = '';
    expiresTime.value = 0;
    user.value = null;
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('expiresTime');
    localStorage.removeItem('username');
  }

  async function logout() {
    const rt = localStorage.getItem('refreshToken') || refreshToken.value;
    const at = localStorage.getItem('accessToken') || accessToken.value;
    try {
      if (at || rt) {
        await postAdminApiSystemAuthLogout(rt ? { refreshToken: rt } : {});
      }
    } catch {
      // proceed with local cleanup even if token already expired
    } finally {
      clearLocalState();
    }
  }

  return {
    accessToken,
    refreshToken,
    expiresTime,
    tenantId,
    user,
    isLoggedIn,
    displayName,
    setTenantId,
    setTokens,
    setUser,
    clearLocalState,
    logout,
  };
});
