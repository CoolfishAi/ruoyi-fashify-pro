<template>
  <div class="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 text-center">
    <div class="text-6xl font-bold text-blue-500 mb-3">404</div>
    <h1 class="text-xl font-semibold text-slate-800 dark:text-slate-100 mb-2">页面不存在</h1>
    <p class="text-sm text-slate-500 mb-6">请检查访问地址，或从左侧导航重新进入。</p>
    <el-button type="primary" @click="router.push('/dashboard')">返回首页</el-button>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';
const router = useRouter();
</script>
