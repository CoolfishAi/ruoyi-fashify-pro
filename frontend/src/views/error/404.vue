<template>
  <div class="min-h-screen flex flex-col items-center justify-center bg-slate-50">
    <div class="text-7xl font-bold text-slate-300">404</div>
    <p class="mt-4 text-slate-500">抱歉，您访问的页面不存在</p>
    <el-button type="primary" class="mt-6" @click="router.push('/')">返回首页</el-button>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';

const router = useRouter();
</script>
