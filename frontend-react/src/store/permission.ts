import { create } from 'zustand';
import { getAdminApiSystemAuthGetPermissionInfo, unwrapApi } from '@/api';
import { useAuthStore, type AuthUserProfile } from '@/store/auth';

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

export interface PermissionInfoResponse {
  user: AuthUserProfile;
  roles: string[];
  permissions: string[];
  menus: MenuNode[];
}

export interface PermissionState {
  roles: string[];
  permissions: string[];
  menus: MenuNode[];
  loaded: boolean;
  fetchPermissionInfo: () => Promise<PermissionInfoResponse>;
  hasPermission: (required: string | string[]) => boolean;
  hasRole: (required: string | string[]) => boolean;
  reset: () => void;
}

let inflightPermPromise: Promise<PermissionInfoResponse> | null = null;

export const usePermissionStore = create<PermissionState>((set, get) => ({
  roles: [],
  permissions: [],
  menus: [],
  loaded: false,

  fetchPermissionInfo: () => {
    if (inflightPermPromise) return inflightPermPromise;

    const promise = unwrapApi(getAdminApiSystemAuthGetPermissionInfo())
      .then((res) => {
        if (inflightPermPromise !== promise) return res;
        useAuthStore.getState().setUser(res.user);
        set({
          roles: res.roles,
          permissions: res.permissions,
          menus: res.menus,
          loaded: true,
        });
        return res;
      })
      .finally(() => {
        if (inflightPermPromise === promise) {
          inflightPermPromise = null;
        }
      });

    inflightPermPromise = promise;
    return promise;
  },

  hasPermission: (required) => {
    if (!required || (Array.isArray(required) && required.length === 0)) return true;
    const { permissions, roles } = get();
    if (permissions.includes('*:*:*') || roles.includes('super_admin')) return true;
    const list = Array.isArray(required) ? required : [required];
    return list.some((perm) => permissions.includes(perm));
  },

  hasRole: (required) => {
    if (!required || (Array.isArray(required) && required.length === 0)) return true;
    const { roles } = get();
    if (roles.includes('super_admin')) return true;
    const list = Array.isArray(required) ? required : [required];
    return list.some((role) => roles.includes(role));
  },

  reset: () => {
    inflightPermPromise = null;
    set({
      roles: [],
      permissions: [],
      menus: [],
      loaded: false,
    });
  },
}));
