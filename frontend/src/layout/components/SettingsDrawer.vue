<template>
  <el-drawer v-model="appStore.settingsOpen" title="界面设置" size="300px">
    <div class="space-y-6">
      <div class="flex items-center justify-between">
        <span class="text-sm">深色模式</span>
        <el-switch v-model="appStore.dark" />
      </div>

      <div>
        <div class="text-sm mb-2">主题主色</div>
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
        <div class="text-sm mb-2">组件尺寸</div>
        <el-radio-group v-model="appStore.size" size="small">
          <el-radio-button value="small">紧凑</el-radio-button>
          <el-radio-button value="default">默认</el-radio-button>
          <el-radio-button value="large">宽松</el-radio-button>
        </el-radio-group>
      </div>

      <div class="flex items-center justify-between">
        <span class="text-sm">显示多标签栏</span>
        <el-switch v-model="appStore.showTagsView" />
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { THEME_COLORS, useAppStore } from '@/store/modules/app';

const appStore = useAppStore();
</script>
