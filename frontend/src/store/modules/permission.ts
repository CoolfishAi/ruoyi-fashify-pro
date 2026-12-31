import { defineStore } from 'pinia';
import request from '@/utils/request';

export interface MenuNode {
  id: number;
  name: string;
  path: string;
  icon?: string;
  type: number;
  children?: MenuNode[];
}

export const usePermissionStore = defineStore('permission', {
  state: () => ({
    roles: [] as string[],
    permissions: [] as string[],
    menus: [] as MenuNode[],
    loaded: false,
  }),
  actions: {
    async fetchPermissionInfo() {
      const data = await request.get<any, { roles: string[]; permissions: string[]; menus: MenuNode[] }>(
        '/system/auth/get-permission-info'
      );
      this.roles = data.roles || [];
      this.permissions = data.permissions || [];
      this.menus = data.menus || [];
      this.loaded = true;
    },
    reset() {
      this.roles = [];
      this.permissions = [];
      this.menus = [];
      this.loaded = false;
    },
  },
});
