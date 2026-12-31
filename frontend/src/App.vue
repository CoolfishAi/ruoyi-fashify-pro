<template>
  <el-config-provider :locale="elLocale" :size="appStore.size">
    <router-view />
  </el-config-provider>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import en from 'element-plus/es/locale/lang/en';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import { useAppStore } from '@/store/modules/app';

const appStore = useAppStore();
const elLocale = computed(() => (appStore.locale === 'en-US' ? en : zhCn));
</script>
