<template>
  <el-popover v-model:visible="open" placement="bottom-start" :width="340" trigger="click">
    <template #reference>
      <el-input :model-value="modelValue" readonly placeholder="选择菜单图标" class="cursor-pointer">
        <template #prefix>
          <el-icon v-if="modelValue"><component :is="modelValue" /></el-icon>
          <el-icon v-else><Grid /></el-icon>
        </template>
      </el-input>
    </template>

    <div class="space-y-2">
      <el-input v-model="keyword" placeholder="搜索图标名称" clearable size="small" />
      <div class="grid grid-cols-5 gap-1.5 max-h-56 overflow-y-auto pt-1">
        <button
          v-for="name in filteredIcons"
          :key="name"
          type="button"
          class="flex flex-col items-center justify-center p-2 rounded border text-xs hover:bg-blue-50 dark:hover:bg-slate-800 transition-colors"
          :class="modelValue === name ? 'border-blue-500 text-blue-600 bg-blue-50 dark:bg-slate-800' : 'border-slate-200 dark:border-slate-700'"
          :title="name"
          @click="selectIcon(name)"
        >
          <el-icon :size="18"><component :is="name" /></el-icon>
        </button>
      </div>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';

const ICON_PRESETS = [
  'Odometer', 'Setting', 'User', 'Avatar', 'Menu', 'OfficeBuilding', 'Postcard',
  'Collection', 'Suitcase', 'Bell', 'Connection', 'Cpu', 'Tools', 'Document',
  'FolderOpened', 'Timer', 'MagicStick', 'Monitor', 'Grid', 'List', 'Key',
  'Lock', 'DataLine', 'PieChart', 'Files', 'Picture', 'Upload', 'Download',
  'Message', 'ChatDotRound', 'Search', 'Star', 'Promotion', 'Shield', 'Link',
];

defineProps<{
  modelValue: string;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
}>();

const open = ref(false);
const keyword = ref('');

const filteredIcons = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return ICON_PRESETS;
  return ICON_PRESETS.filter((n) => n.toLowerCase().includes(kw));
});

function selectIcon(name: string) {
  emit('update:modelValue', name);
  open.value = false;
}
</script>
