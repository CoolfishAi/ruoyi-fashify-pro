<template>
  <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
    <el-card shadow="never">
      <div class="text-sm text-slate-500">后端健康状态</div>
      <div class="mt-2 text-2xl font-bold" :class="health === 'ok' ? 'text-emerald-600' : 'text-rose-500'">
        {{ health === 'ok' ? '运行正常' : '检查中...' }}
      </div>
      <div class="mt-2 text-xs text-slate-400">上次检查：{{ lastChecked || '-' }}</div>
    </el-card>
    <el-card shadow="never">
      <div class="text-sm text-slate-500">API 文档 (Swagger)</div>
      <div class="mt-3">
        <el-link type="primary" href="http://127.0.0.1:3000/docs" target="_blank">打开 OpenAPI 文档</el-link>
      </div>
    </el-card>
    <el-card shadow="never">
      <div class="text-sm text-slate-500">Prometheus 指标</div>
      <div class="mt-3">
        <el-link type="primary" href="http://127.0.0.1:3000/metrics" target="_blank">查看 /metrics 原始指标</el-link>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';

const health = ref('');
const lastChecked = ref('');

async function checkHealth() {
  try {
    const res = await fetch('/admin-api/../health');
    const data = await res.json();
    health.value = data.status || 'ok';
    lastChecked.value = new Date().toLocaleTimeString();
  } catch {
    health.value = 'error';
  }
}

onMounted(() => {
  void checkHealth();
});
</script>
