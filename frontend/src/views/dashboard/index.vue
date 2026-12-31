<template>
  <div class="space-y-4">
    <div class="grid grid-cols-1 md:grid-cols-4 gap-4">
      <el-card shadow="never">
        <div class="text-sm text-slate-500">系统用户总数</div>
        <div class="mt-2 text-3xl font-bold text-slate-800">{{ stats.users }}</div>
      </el-card>
      <el-card shadow="never">
        <div class="text-sm text-slate-500">系统角色总数</div>
        <div class="mt-2 text-3xl font-bold text-blue-600">{{ stats.roles }}</div>
      </el-card>
      <el-card shadow="never">
        <div class="text-sm text-slate-500">多租户数量</div>
        <div class="mt-2 text-3xl font-bold text-emerald-600">{{ stats.tenants }}</div>
      </el-card>
      <el-card shadow="never">
        <div class="text-sm text-slate-500">参数配置项</div>
        <div class="mt-2 text-3xl font-bold text-amber-600">{{ stats.configs }}</div>
      </el-card>
    </div>

    <el-card shadow="never">
      <template #header>
        <span class="font-medium text-slate-700">快捷入口</span>
      </template>
      <div class="flex flex-wrap gap-3">
        <el-button type="primary" @click="router.push('/system/user')">用户管理</el-button>
        <el-button @click="router.push('/system/role')">角色管理</el-button>
        <el-button @click="router.push('/system/tenant')">租户管理</el-button>
        <el-button @click="router.push('/infra/config')">参数配置</el-button>
        <el-button @click="router.push('/infra/log')">操作日志</el-button>
        <el-button @click="router.push('/infra/monitor')">系统监控</el-button>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive } from 'vue';
import { useRouter } from 'vue-router';
import request from '@/utils/request';

const router = useRouter();
const stats = reactive({ users: 0, roles: 0, tenants: 0, configs: 0 });

async function loadStats() {
  const [u, r, t, c] = await Promise.allSettled([
    request.get<any, { total: number }>('/system/user/page', { params: { pageNo: 1, pageSize: 1 } }),
    request.get<any, { total: number }>('/system/role/page', { params: { pageNo: 1, pageSize: 1 } }),
    request.get<any, { total: number }>('/system/tenant/page', { params: { pageNo: 1, pageSize: 1 } }),
    request.get<any, { total: number }>('/infra/config/page', { params: { pageNo: 1, pageSize: 1 } }),
  ]);
  if (u.status === 'fulfilled') stats.users = u.value.total;
  if (r.status === 'fulfilled') stats.roles = r.value.total;
  if (t.status === 'fulfilled') stats.tenants = t.value.total;
  if (c.status === 'fulfilled') stats.configs = c.value.total;
}

onMounted(() => {
  void loadStats();
});
</script>
