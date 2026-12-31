<template>
  <div class="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 text-center">
    <div class="text-6xl font-bold text-rose-500 mb-3">500</div>
    <h1 class="text-xl font-semibold text-slate-800 dark:text-slate-100 mb-2">服务暂时不可用</h1>
    <p class="text-sm text-slate-500 mb-6">后端服务响应异常，请稍后重试。</p>
    <el-button type="primary" @click="router.push('/dashboard')">返回首页</el-button>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';
const router = useRouter();
</script>
