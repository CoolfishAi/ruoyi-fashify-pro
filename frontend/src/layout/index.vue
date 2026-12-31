<template>
  <el-container class="h-screen w-screen overflow-hidden">
    <el-aside width="220px" class="bg-slate-900 text-white flex flex-col">
      <div class="h-14 flex items-center justify-center font-bold text-lg border-b border-slate-800">
        RuoYi-Fastify-Pro
      </div>
      <el-menu
        :default-active="route.path"
        router
        background-color="#0f172a"
        text-color="#cbd5e1"
        active-text-color="#38bdf8"
        class="border-r-0 flex-1 overflow-y-auto"
      >
        <SidebarItem v-for="item in navMenus" :key="item.id" :item="item" />
      </el-menu>
    </el-aside>

    <el-container>
      <el-header class="bg-white border-b flex items-center justify-between px-6">
        <span class="font-medium text-slate-700">{{ route.meta.title || '控制台' }}</span>
        <div class="flex items-center gap-4">
          <NotifyBell />
          <span class="text-sm text-slate-500">{{ username }}</span>
          <el-button type="danger" link @click="handleLogout">退出登录</el-button>
        </div>
      </el-header>

      <el-main class="bg-slate-50 p-6 overflow-auto">
        <router-view />
      </el-main>
    </el-container>
  </el-container>
</template>

<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import request from '@/utils/request';
import type { MenuNode } from '@/store/modules/permission';
import SidebarItem from './components/SidebarItem.vue';
import NotifyBell from './components/NotifyBell.vue';

const route = useRoute();
const router = useRouter();
const username = localStorage.getItem('username') || 'admin';

const navMenus: MenuNode[] = [
  { id: 0, name: '首页大盘', path: '/dashboard', type: 2 },
  {
    id: 100,
    name: '系统管理',
    path: '/system',
    type: 1,
    children: [
      { id: 101, name: '用户管理', path: '/system/user', type: 2 },
      { id: 102, name: '角色管理', path: '/system/role', type: 2 },
      { id: 103, name: '菜单管理', path: '/system/menu', type: 2 },
      { id: 104, name: '部门管理', path: '/system/dept', type: 2 },
      { id: 105, name: '字典管理', path: '/system/dict', type: 2 },
      { id: 106, name: '租户管理', path: '/system/tenant', type: 2 },
    ],
  },
  {
    id: 200,
    name: '基础设施',
    path: '/infra',
    type: 1,
    children: [
      { id: 201, name: '参数配置', path: '/infra/config', type: 2 },
      { id: 202, name: '操作日志', path: '/infra/log', type: 2 },
      { id: 203, name: '系统监控', path: '/infra/monitor', type: 2 },
    ],
  },
];

async function handleLogout() {
  try {
    await request.post('/system/auth/logout');
  } finally {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('username');
    void router.push('/login');
  }
}
</script>
