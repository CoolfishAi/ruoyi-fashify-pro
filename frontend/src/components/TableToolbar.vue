<template>
  <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
    <div class="flex flex-wrap items-center gap-2">
      <slot />
    </div>
    <div class="flex items-center gap-2">
      <slot name="right" />
      <el-tooltip v-if="showSearchToggle" :content="showSearch ? '收起筛选' : '展开筛选'" placement="top">
        <el-button circle aria-label="切换筛选栏" @click="emit('update:showSearch', !showSearch)">
          <el-icon><Search /></el-icon>
        </el-button>
      </el-tooltip>
      <el-tooltip content="刷新数据" placement="top">
        <el-button circle aria-label="刷新数据" @click="emit('refresh')">
          <el-icon><Refresh /></el-icon>
        </el-button>
      </el-tooltip>
      <el-popover v-if="columns && columns.length > 0" placement="bottom-end" :width="200" trigger="click">
        <template #reference>
          <el-button circle aria-label="列显示设置">
            <el-icon><Setting /></el-icon>
          </el-button>
        </template>
        <div class="space-y-1">
          <div class="text-xs font-semibold text-slate-500 mb-2">显示列配置</div>
          <div v-for="col in columns" :key="col.key" class="flex items-center">
            <el-checkbox v-model="col.visible">{{ col.label }}</el-checkbox>
          </div>
        </div>
      </el-popover>
    </div>
  </div>
</template>

<script setup lang="ts">
export interface TableColumnToggle {
  key: string;
  label: string;
  visible: boolean;
}

withDefaults(
  defineProps<{
    showSearch?: boolean;
    showSearchToggle?: boolean;
    columns?: TableColumnToggle[];
  }>(),
  {
    showSearch: true,
    showSearchToggle: false,
    columns: () => [],
  }
);

const emit = defineEmits<{
  (e: 'refresh'): void;
  (e: 'update:showSearch', value: boolean): void;
}>();
</script>
