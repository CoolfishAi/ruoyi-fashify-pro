<template>
  <div class="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 text-center">
    <div class="text-6xl font-bold text-amber-500 mb-3">403</div>
    <h1 class="text-xl font-semibold text-slate-800 dark:text-slate-100 mb-2">无权访问当前页面</h1>
    <p class="text-sm text-slate-500 mb-6">当前账号缺少对应菜单或接口权限，请联系管理员授权。</p>
    <el-button type="primary" @click="router.push('/dashboard')">返回首页</el-button>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';
const router = useRouter();
</script>
