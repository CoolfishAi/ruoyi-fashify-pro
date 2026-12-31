<template>
  <el-sub-menu v-if="item.children && item.children.length" :index="item.path || String(item.id)">
    <template #title>
      <span>{{ item.name }}</span>
    </template>
    <SidebarItem v-for="child in item.children" :key="child.id" :item="child" />
  </el-sub-menu>
  <el-menu-item v-else :index="item.path">
    <span>{{ item.name }}</span>
  </el-menu-item>
</template>

<script setup lang="ts">
import type { MenuNode } from '@/store/modules/permission';

defineOptions({ name: 'SidebarItem' });
defineProps<{ item: MenuNode }>();
</script>
