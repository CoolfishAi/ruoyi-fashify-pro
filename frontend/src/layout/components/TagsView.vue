<template>
  <div class="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-1.5 flex items-center justify-between gap-2">
    <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
      <div
        v-for="tab in tagsViewStore.visitedViews"
        :key="tab.path"
        class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs cursor-pointer shrink-0 border transition-colors"
        :class="
          route.path === tab.path
            ? 'bg-blue-600 text-white border-blue-600'
            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
        "
        @click="router.push(tab.fullPath)"
      >
        <span>{{ tab.title }}</span>
        <el-icon
          v-if="!tab.affix"
          class="hover:scale-110"
          aria-label="关闭标签"
          @click.stop="closeTab(tab.path)"
        >
          <Close />
        </el-icon>
      </div>
    </div>

    <el-dropdown trigger="click" @command="handleCommand">
      <el-button size="small" link aria-label="标签操作">
        <el-icon><ArrowDown /></el-icon>
      </el-button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item command="refresh">刷新当前页</el-dropdown-item>
          <el-dropdown-item command="others">关闭其他标签</el-dropdown-item>
          <el-dropdown-item command="all">关闭全部标签</el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </div>
</template>

<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import { useTagsViewStore } from '@/store/modules/tagsView';

const route = useRoute();
const router = useRouter();
const tagsViewStore = useTagsViewStore();

function closeTab(path: string) {
  const fallback = tagsViewStore.delView(path);
  if (route.path === path && fallback) {
    void router.push(fallback.fullPath);
  }
}

function handleCommand(cmd: string) {
  if (cmd === 'refresh') {
    tagsViewStore.triggerRefresh(route.fullPath, String(route.name || ''));
  } else if (cmd === 'others') {
    tagsViewStore.delOthers(route.path);
  } else if (cmd === 'all') {
    tagsViewStore.delAll();
    void router.push('/dashboard');
  }
}
</script>
