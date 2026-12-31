<template>
  <el-tag :type="tagType" size="small">
    {{ label }}
  </el-tag>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useDict } from '@/hooks/useDict';

type TagType = 'primary' | 'success' | 'info' | 'warning' | 'danger';
const VALID_TYPES = new Set<TagType>(['primary', 'success', 'info', 'warning', 'danger']);

const props = defineProps<{
  type: string;
  value: string | number | boolean | null | undefined;
}>();

const { getItem } = useDict(props.type);

const item = computed(() => getItem(props.value));
const label = computed(() => item.value?.label ?? String(props.value ?? ''));
const tagType = computed<TagType>(() => {
  const color = item.value?.colorType as TagType | undefined;
  return color && VALID_TYPES.has(color) ? color : 'info';
});
</script>
