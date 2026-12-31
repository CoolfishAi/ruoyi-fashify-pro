<template>
  <div class="space-y-5">
    <div class="flex items-center justify-between">
      <div class="flex items-center gap-3">
        <el-tag :type="healthState === 'ok' ? 'success' : healthState === 'loading' ? 'info' : 'danger'">
          {{ healthState === 'ok' ? '全链路健康' : healthState === 'loading' ? '检查中...' : '服务异常' }}
        </el-tag>
        <span v-if="health" class="text-xs text-slate-500">
          PostgreSQL {{ health.postgres.ok ? `${health.postgres.latencyMs}ms` : '异常' }} · Redis {{ health.redis.ok ? `${health.redis.latencyMs}ms` : '异常' }}
        </span>
      </div>
      <div class="flex items-center gap-3">
        <el-switch v-model="autoRefresh" active-text="每 10s 刷新" />
        <el-button type="primary" size="small" :loading="loading" @click="refreshAll">立即刷新</el-button>
      </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <!-- Server Metrics -->
      <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
        <h2 class="font-semibold text-base mb-4">Node.js 运行时与主机信息</h2>
        <el-descriptions v-if="server" :column="2" border size="small">
          <el-descriptions-item label="Node 版本">{{ server.nodeVersion }}</el-descriptions-item>
          <el-descriptions-item label="系统架构">{{ server.platform }} / {{ server.arch }}</el-descriptions-item>
          <el-descriptions-item label="CPU 核心">{{ server.cpuCores }} 核</el-descriptions-item>
          <el-descriptions-item label="运行时长">{{ formatUptime(server.uptimeSeconds) }}</el-descriptions-item>
          <el-descriptions-item label="进程 RSS">{{ server.memory.rssMb }} MB</el-descriptions-item>
          <el-descriptions-item label="V8 堆内存">{{ server.memory.heapUsedMb }} / {{ server.memory.heapTotalMb }} MB</el-descriptions-item>
          <el-descriptions-item label="系统总内存">{{ server.memory.totalMb }} MB</el-descriptions-item>
          <el-descriptions-item label="系统可用内存">{{ server.memory.freeMb }} MB</el-descriptions-item>
        </el-descriptions>
      </div>

      <!-- Redis Metrics -->
      <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
        <h2 class="font-semibold text-base mb-4">Redis 缓存与会话状态</h2>
        <el-descriptions v-if="redis" :column="2" border size="small">
          <el-descriptions-item label="Redis 版本">{{ redis.version }}</el-descriptions-item>
          <el-descriptions-item label="当前键总数">{{ redis.dbSize }}</el-descriptions-item>
          <el-descriptions-item label="已用内存">{{ redis.usedMemoryHuman }}</el-descriptions-item>
          <el-descriptions-item label="连接客户端">{{ redis.connectedClients }}</el-descriptions-item>
          <el-descriptions-item label="命中次数">{{ redis.keyspaceHits }}</el-descriptions-item>
          <el-descriptions-item label="未命中次数">{{ redis.keyspaceMisses }}</el-descriptions-item>
          <el-descriptions-item label="命中率" :span="2">{{ hitRate }}</el-descriptions-item>
        </el-descriptions>
      </div>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
        <div class="text-sm font-semibold">OpenAPI / Swagger 契约文档</div>
        <p class="text-xs text-slate-500 mt-1">后端所有接口均提供 Zod 强类型入参与出参定义，可直接驱动 Orval 自动代码生成。</p>
        <div class="mt-3 flex gap-3">
          <a v-if="health?.docsEnabled" :href="docsUrl" target="_blank" class="text-sm text-blue-600 hover:underline">打开 Swagger UI</a>
          <span v-else class="text-xs text-slate-400">生产环境已默认关闭在线文档</span>
        </div>
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
        <div class="text-sm font-semibold">Prometheus & Grafana 监控栈</div>
        <p class="text-xs text-slate-500 mt-1">指标端点已对接 <code>docker-compose.monitor.yml</code> 中的 Prometheus 采集器。</p>
        <div class="mt-3 text-xs text-slate-500">端点路径：<code>/metrics</code>（生产可通过 <code>METRICS_TOKEN</code> 保护）</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import {
  getAdminApiInfraMonitorHealth,
  getAdminApiInfraMonitorRedis,
  getAdminApiInfraMonitorServer,
  unwrapApi,
} from '@/api';

defineOptions({ name: 'InfraMonitor' });

interface HealthData {
  status: string;
  timestamp: string;
  postgres: { ok: boolean; latencyMs: number };
  redis: { ok: boolean; latencyMs: number };
  docsEnabled: boolean;
}

interface ServerData {
  nodeVersion: string;
  platform: string;
  arch: string;
  hostname: string;
  uptimeSeconds: number;
  cpuCores: number;
  loadAvg: number[];
  memory: { totalMb: number; freeMb: number; rssMb: number; heapUsedMb: number; heapTotalMb: number };
}

interface RedisData {
  version: string;
  connectedClients: number;
  usedMemoryHuman: string;
  uptimeSeconds: number;
  dbSize: number;
  keyspaceHits: number;
  keyspaceMisses: number;
}

const loading = ref(false);
const autoRefresh = ref(false);
const healthState = ref<'loading' | 'ok' | 'error'>('loading');
const health = ref<HealthData | null>(null);
const server = ref<ServerData | null>(null);
const redis = ref<RedisData | null>(null);

const docsUrl = computed(() => `${window.location.protocol}//${window.location.hostname}:3000/docs`);

const hitRate = computed(() => {
  if (!redis.value) return '-';
  const total = redis.value.keyspaceHits + redis.value.keyspaceMisses;
  if (total === 0) return '暂无统计';
  return `${((redis.value.keyspaceHits / total) * 100).toFixed(1)}%`;
});

function formatUptime(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}h ${m}m ${s}s`;
}

async function refreshAll() {
  loading.value = true;
  try {
    const [h, s, r] = await Promise.all([
      unwrapApi(getAdminApiInfraMonitorHealth()),
      unwrapApi(getAdminApiInfraMonitorServer()),
      unwrapApi(getAdminApiInfraMonitorRedis()),
    ]);
    health.value = h;
    server.value = s;
    redis.value = r;
    healthState.value = h.status === 'ok' ? 'ok' : 'error';
  } catch {
    healthState.value = 'error';
  } finally {
    loading.value = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

function stopAutoRefresh() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

function syncAutoRefresh(enabled: boolean) {
  stopAutoRefresh();
  if (enabled) {
    timer = setInterval(() => void refreshAll(), 10_000);
  }
}

watch(autoRefresh, (enabled) => {
  syncAutoRefresh(enabled);
});

onMounted(() => {
  void refreshAll();
});

onActivated(() => {
  syncAutoRefresh(autoRefresh.value);
});

onDeactivated(() => {
  stopAutoRefresh();
});

onBeforeUnmount(() => {
  stopAutoRefresh();
});
</script>
