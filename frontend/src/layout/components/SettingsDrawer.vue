<template>
  <el-drawer v-model="appStore.settingsOpen" :title="t('settings.title')" size="300px">
    <div class="space-y-6">
      <div class="flex items-center justify-between">
        <span class="text-sm">{{ t('settings.darkMode') }}</span>
        <el-switch v-model="appStore.dark" />
      </div>

      <div>
        <div class="text-sm mb-2">{{ t('settings.language') }}</div>
        <el-radio-group v-model="appStore.locale" size="small">
          <el-radio-button value="zh-CN">中文</el-radio-button>
          <el-radio-button value="en-US">English</el-radio-button>
        </el-radio-group>
      </div>

      <div>
        <div class="text-sm mb-2">{{ t('settings.primaryColor') }}</div>
        <div class="flex items-center gap-2">
          <button
            v-for="color in THEME_COLORS"
            :key="color.value"
            type="button"
            class="w-7 h-7 rounded-full border-2 transition-transform"
            :style="{ backgroundColor: color.value }"
            :class="appStore.primaryColor === color.value ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'"
            :title="color.name"
            @click="appStore.primaryColor = color.value"
          />
        </div>
      </div>

      <div>
        <div class="text-sm mb-2">{{ t('settings.componentSize') }}</div>
        <el-radio-group v-model="appStore.size" size="small">
          <el-radio-button value="small">{{ t('settings.sizeSmall') }}</el-radio-button>
          <el-radio-button value="default">{{ t('settings.sizeDefault') }}</el-radio-button>
          <el-radio-button value="large">{{ t('settings.sizeLarge') }}</el-radio-button>
        </el-radio-group>
      </div>

      <div class="flex items-center justify-between">
        <span class="text-sm">{{ t('settings.showTagsView') }}</span>
        <el-switch v-model="appStore.showTagsView" />
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { THEME_COLORS, useAppStore } from '@/store/modules/app';

const { t } = useI18n();
const appStore = useAppStore();
</script>
