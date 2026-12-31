import { defineStore } from 'pinia';
import { ref } from 'vue';
import { getAdminApiSystemAuthGetPermissionInfo, unwrapApi } from '@/api';
import { useAuthStore, type AuthUserProfile } from '@/store/modules/auth';

export interface MenuNode {
  id: number;
  parentId?: number;
  name: string;
  permission?: string;
  type: number;
  sort?: number;
  path: string;
  component?: string;
  icon?: string;
  visible?: boolean;
  keepAlive?: boolean;
  status?: number;
  children?: MenuNode[];
}

interface PermissionInfoResponse {
  user: AuthUserProfile;
  roles: string[];
  permissions: string[];
  menus: MenuNode[];
}

export const usePermissionStore = defineStore('permission', () => {
  const roles = ref<string[]>([]);
  const permissions = ref<string[]>([]);
  const menus = ref<MenuNode[]>([]);
  const loaded = ref(false);

  async function fetchPermissionInfo(): Promise<PermissionInfoResponse> {
    const authStore = useAuthStore();
    const res = await unwrapApi(getAdminApiSystemAuthGetPermissionInfo());
    authStore.setUser(res.user);
    roles.value = res.roles;
    permissions.value = res.permissions;
    menus.value = res.menus;
    loaded.value = true;
    return res;
  }

  function hasPermission(required: string | string[]): boolean {
    if (!required || (Array.isArray(required) && required.length === 0)) return true;
    if (permissions.value.includes('*:*:*') || roles.value.includes('super_admin')) return true;
    const list = Array.isArray(required) ? required : [required];
    return list.some((perm) => permissions.value.includes(perm));
  }

  function hasRole(required: string | string[]): boolean {
    if (!required || (Array.isArray(required) && required.length === 0)) return true;
    if (roles.value.includes('super_admin')) return true;
    const list = Array.isArray(required) ? required : [required];
    return list.some((role) => roles.value.includes(role));
  }

  function reset() {
    roles.value = [];
    permissions.value = [];
    menus.value = [];
    loaded.value = false;
  }

  return { roles, permissions, menus, loaded, fetchPermissionInfo, hasPermission, hasRole, reset };
});
