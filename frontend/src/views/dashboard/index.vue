<template>
  <div class="space-y-5">
    <el-skeleton :loading="loading" animated :rows="2">
      <template #default>
        <div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          <div
            v-for="card in statCards"
            :key="card.label"
            class="bg-white dark:bg-slate-900 rounded-xl p-4 shadow-sm border border-slate-200/70 dark:border-slate-800"
          >
            <div class="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>{{ card.label }}</span>
              <el-icon :class="card.colorClass" :size="18"><component :is="card.icon" /></el-icon>
            </div>
            <div class="text-2xl font-bold mt-2 text-slate-800 dark:text-slate-100">{{ card.value }}</div>
          </div>
        </div>
      </template>
    </el-skeleton>

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <!-- 7-Day Activity Chart -->
      <div class="lg:col-span-2 bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
        <div class="flex items-center justify-between mb-4">
          <h2 class="font-semibold text-slate-800 dark:text-slate-100">近 7 天审计与登录趋势</h2>
          <div class="flex items-center gap-4 text-xs text-slate-500">
            <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm bg-blue-500" /> 操作次数</span>
            <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> 登录次数</span>
          </div>
        </div>
        <div class="h-52 flex items-end justify-between gap-3 pt-4 px-2">
          <div v-for="day in trend" :key="day.date" class="flex-1 flex flex-col items-center gap-2">
            <div class="w-full h-36 flex items-end justify-center gap-1.5">
              <div
                class="w-4 rounded-t bg-blue-500 transition-all"
                :style="{ height: barHeight(day.operates) }"
                :title="`操作: ${day.operates}`"
              />
              <div
                class="w-4 rounded-t bg-emerald-500 transition-all"
                :style="{ height: barHeight(day.logins) }"
                :title="`登录: ${day.logins}`"
              />
            </div>
            <span class="text-xs text-slate-500">{{ day.date }}</span>
          </div>
        </div>
      </div>

      <!-- Quick Shortcuts -->
      <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
        <h2 class="font-semibold text-slate-800 dark:text-slate-100 mb-4">快捷入口</h2>
        <div class="grid grid-cols-2 gap-2.5">
          <button
            v-for="item in visibleShortcuts"
            :key="item.path"
            type="button"
            class="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500 hover:bg-blue-50/50 dark:hover:bg-slate-800 transition-colors text-left"
            @click="router.push(item.path)"
          >
            <el-icon class="text-blue-500" :size="18"><component :is="item.icon" /></el-icon>
            <span class="text-sm text-slate-700 dark:text-slate-200 truncate">{{ item.label }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Recent Operate Logs -->
    <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
      <div class="flex items-center justify-between mb-3">
        <h2 class="font-semibold text-slate-800 dark:text-slate-100">最近操作记录</h2>
        <el-button link type="primary" @click="fetchOverview">刷新</el-button>
      </div>
      <el-table :data="recentLogs" size="small" border stripe>
        <el-table-column prop="username" label="操作人" width="110" />
        <el-table-column prop="module" label="模块" width="140" />
        <el-table-column prop="method" label="方法" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.method === 'DELETE' ? 'danger' : row.method === 'POST' ? 'success' : 'warning'">
              {{ row.method }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="url" label="请求地址" show-overflow-tooltip />
        <el-table-column prop="duration" label="耗时" width="90">
          <template #default="{ row }">{{ row.duration }}ms</template>
        </el-table-column>
        <el-table-column prop="createTime" label="时间" width="175">
          <template #default="{ row }">{{ row.createTime.replace('T', ' ').slice(0, 19) }}</template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { getAdminApiInfraMonitorOverview, unwrapApi } from '@/api';
import { usePermissionStore } from '@/store/modules/permission';

defineOptions({ name: 'Dashboard' });

interface OverviewResponse {
  counts: {
    users: number;
    roles: number;
    tenants: number;
    configs: number;
    files: number;
    jobs: number;
    onlineUsers: number;
  };
  recentLogs: Array<{
    id: number;
    username: string;
    module: string;
    method: string;
    url: string;
    resultCode: number;
    duration: number;
    createTime: string;
  }>;
  trend: Array<{ date: string; operates: number; logins: number }>;
}

const router = useRouter();
const permissionStore = usePermissionStore();
const loading = ref(true);

const counts = reactive({
  users: 0,
  roles: 0,
  tenants: 0,
  configs: 0,
  files: 0,
  jobs: 0,
  onlineUsers: 0,
});
const recentLogs = ref<OverviewResponse['recentLogs']>([]);
const trend = ref<OverviewResponse['trend']>([]);

const statCards = computed(() => [
  { label: '用户总数', value: counts.users, icon: 'User', colorClass: 'text-blue-500' },
  { label: '在线会话', value: counts.onlineUsers, icon: 'Connection', colorClass: 'text-emerald-500' },
  { label: '角色数量', value: counts.roles, icon: 'Avatar', colorClass: 'text-indigo-500' },
  { label: '租户数量', value: counts.tenants, icon: 'Suitcase', colorClass: 'text-amber-500' },
  { label: '文件空间', value: counts.files, icon: 'FolderOpened', colorClass: 'text-cyan-500' },
  { label: '定时任务', value: counts.jobs, icon: 'Timer', colorClass: 'text-rose-500' },
]);

const shortcuts = [
  { label: '用户管理', path: '/system/user', icon: 'User', perm: 'system:user:query' },
  { label: '角色权限', path: '/system/role', icon: 'Avatar', perm: 'system:role:query' },
  { label: '文件空间', path: '/infra/file', icon: 'FolderOpened', perm: 'infra:file:query' },
  { label: '定时任务', path: '/infra/job', icon: 'Timer', perm: 'infra:job:query' },
  { label: '代码生成', path: '/infra/codegen', icon: 'MagicStick', perm: 'infra:codegen:query' },
  { label: '系统监控', path: '/infra/monitor', icon: 'Monitor', perm: 'infra:monitor:query' },
];

const visibleShortcuts = computed(() => shortcuts.filter((s) => permissionStore.hasPermission(s.perm)));

const maxTrendValue = computed(() =>
  Math.max(1, ...trend.value.flatMap((d) => [d.operates, d.logins]))
);

function barHeight(val: number) {
  if (val === 0) return '6px';
  return `${Math.max(12, Math.round((val / maxTrendValue.value) * 100))}%`;
}

async function fetchOverview() {
  loading.value = true;
  try {
    const res = await unwrapApi(getAdminApiInfraMonitorOverview());
    Object.assign(counts, res.counts);
    recentLogs.value = res.recentLogs;
    trend.value = res.trend;
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void fetchOverview();
});
</script>
