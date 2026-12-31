import { defineStore } from 'pinia';
import { nextTick, ref } from 'vue';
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
  const refreshVersions = ref<Record<string, number>>({});

  function getRefreshVersion(fullPath: string): number {
    return refreshVersions.value[fullPath] ?? 0;
  }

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
    delete refreshVersions.value[removed.fullPath];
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
    refreshVersions.value = {};
  }

  function triggerRefresh(fullPath: string, name?: string) {
    const tab = visitedViews.value.find((v) => v.fullPath === fullPath);
    if (name) {
      cachedViews.value = cachedViews.value.filter((n) => n !== name);
    }
    refreshVersions.value[fullPath] = (refreshVersions.value[fullPath] ?? 0) + 1;
    if (name && tab?.keepAlive !== false) {
      void nextTick(() => {
        if (!cachedViews.value.includes(name)) {
          cachedViews.value.push(name);
        }
      });
    }
  }

  function reset() {
    delAll();
  }

  return {
    visitedViews,
    cachedViews,
    refreshVersions,
    getRefreshVersion,
    addView,
    delView,
    delOthers,
    delAll,
    triggerRefresh,
    reset,
  };
});
