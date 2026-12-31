import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { RouteLocationNormalizedLoaded } from 'vue-router';

export interface VisitedTab {
  path: string;
  fullPath: string;
  name: string;
  title: string;
  affix?: boolean;
  keepAlive?: boolean;
}

const HOME_TAB: VisitedTab = {
  path: '/dashboard',
  fullPath: '/dashboard',
  name: 'Dashboard',
  title: '首页大盘',
  affix: true,
  keepAlive: true,
};

export const useTagsViewStore = defineStore('tagsView', () => {
  const visitedViews = ref<VisitedTab[]>([HOME_TAB]);
  const cachedViews = ref<string[]>(['Dashboard']);
  const refreshCounter = ref(0);

  function addView(route: RouteLocationNormalizedLoaded) {
    if (!route.path || route.path === '/login' || route.meta?.hideTab) return;
    const title = String(route.meta?.title || route.name || route.path);
    const name = String(route.name || '');
    const keepAlive = route.meta?.keepAlive !== false;

    const existing = visitedViews.value.find((v) => v.path === route.path);
    if (!existing) {
      visitedViews.value.push({
        path: route.path,
        fullPath: route.fullPath,
        name,
        title,
        affix: route.path === '/dashboard',
        keepAlive,
      });
    } else {
      existing.fullPath = route.fullPath;
      existing.title = title;
    }

    if (keepAlive && name && !cachedViews.value.includes(name)) {
      cachedViews.value.push(name);
    }
  }

  function delView(path: string): VisitedTab | undefined {
    const idx = visitedViews.value.findIndex((v) => v.path === path);
    if (idx === -1 || visitedViews.value[idx].affix) return undefined;
    const [removed] = visitedViews.value.splice(idx, 1);
    if (removed.name) {
      cachedViews.value = cachedViews.value.filter((n) => n !== removed.name);
    }
    return visitedViews.value[Math.max(0, idx - 1)];
  }

  function delOthers(path: string) {
    visitedViews.value = visitedViews.value.filter((v) => v.affix || v.path === path);
    cachedViews.value = visitedViews.value.filter((v) => v.keepAlive && v.name).map((v) => v.name);
  }

  function delAll() {
    visitedViews.value = [HOME_TAB];
    cachedViews.value = ['Dashboard'];
  }

  function triggerRefresh(name?: string) {
    if (name) {
      cachedViews.value = cachedViews.value.filter((n) => n !== name);
    }
    refreshCounter.value += 1;
  }

  function reset() {
    delAll();
  }

  return {
    visitedViews,
    cachedViews,
    refreshCounter,
    addView,
    delView,
    delOthers,
    delAll,
    triggerRefresh,
    reset,
  };
});
