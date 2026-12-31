<template>
  <el-select
    :model-value="modelValue"
    :placeholder="placeholder"
    :clearable="clearable"
    class="w-full"
    @update:model-value="onUpdate"
  >
    <el-option
      v-for="item in options"
      :key="item.value"
      :label="item.label"
      :value="valueType === 'number' ? Number(item.value) : item.value"
    />
  </el-select>
</template>

<script setup lang="ts">
import { useDict } from '@/hooks/useDict';

const props = withDefaults(
  defineProps<{
    type: string;
    modelValue: string | number | undefined;
    valueType?: 'string' | 'number';
    placeholder?: string;
    clearable?: boolean;
  }>(),
  {
    valueType: 'number',
    placeholder: '请选择',
    clearable: true,
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string | number | undefined): void;
}>();

const { options } = useDict(props.type);

function onUpdate(val: string | number | undefined) {
  emit('update:modelValue', val === '' ? undefined : val);
}
</script>
