<template>
  <div v-if="total > 0" class="flex justify-end mt-4">
    <el-pagination
      :current-page="page"
      :page-size="limit"
      :page-sizes="pageSizes"
      :total="total"
      background
      layout="total, sizes, prev, pager, next, jumper"
      @current-change="onPageChange"
      @size-change="onSizeChange"
    />
  </div>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    total: number;
    page: number;
    limit: number;
    pageSizes?: number[];
  }>(),
  {
    pageSizes: () => [10, 20, 50, 100],
  }
);

const emit = defineEmits<{
  (e: 'update:page', value: number): void;
  (e: 'update:limit', value: number): void;
  (e: 'change'): void;
}>();

function onPageChange(nextPage: number) {
  emit('update:page', nextPage);
  emit('change');
}

function onSizeChange(nextSize: number) {
  emit('update:limit', nextSize);
  emit('update:page', 1);
  emit('change');
}
</script>
