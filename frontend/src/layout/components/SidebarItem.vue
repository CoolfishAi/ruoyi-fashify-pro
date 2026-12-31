<template>
  <template v-if="item.visible !== false && item.type !== 3">
    <el-sub-menu v-if="visibleChildren.length > 0" :index="item.path || String(item.id)">
      <template #title>
        <el-icon v-if="item.icon"><component :is="item.icon" /></el-icon>
        <span>{{ item.name }}</span>
      </template>
      <SidebarItem v-for="child in visibleChildren" :key="child.id" :item="child" />
    </el-sub-menu>
    <el-menu-item v-else :index="item.path">
      <el-icon v-if="item.icon"><component :is="item.icon" /></el-icon>
      <template #title>{{ item.name }}</template>
    </el-menu-item>
  </template>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { MenuNode } from '@/store/modules/permission';

const props = defineProps<{ item: MenuNode }>();

const visibleChildren = computed(() =>
  (props.item.children ?? []).filter((c) => c.visible !== false && c.type !== 3)
);
</script>
