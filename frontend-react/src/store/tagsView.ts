import { create } from 'zustand';

export interface VisitedTab {
  path: string;
  fullPath: string;
  name: string;
  title: string;
  affix?: boolean;
  keepAlive?: boolean;
}

export const HOME_TAB: VisitedTab = {
  path: '/dashboard',
  fullPath: '/dashboard',
  name: 'Dashboard',
  title: '首页大盘',
  affix: true,
  keepAlive: true,
};

export interface AddTabInput {
  path: string;
  fullPath?: string;
  name?: string;
  title: string;
  affix?: boolean;
  keepAlive?: boolean;
}

export interface TagsViewState {
  visitedViews: VisitedTab[];
  refreshVersions: Record<string, number>;
  getRefreshVersion: (fullPath: string) => number;
  addView: (tab: AddTabInput) => void;
  delView: (path: string) => VisitedTab | undefined;
  delOthers: (path: string) => void;
  delAll: () => void;
  triggerRefresh: (fullPath: string) => void;
  reset: () => void;
}

export const useTagsViewStore = create<TagsViewState>((set, get) => ({
  visitedViews: [HOME_TAB],
  refreshVersions: {},

  getRefreshVersion: (fullPath) => get().refreshVersions[fullPath] ?? 0,

  addView: (tab) => {
    if (!tab.path || tab.path === '/login') return;
    const fullPath = tab.fullPath || tab.path;
    const name = tab.name ?? '';
    const keepAlive = tab.keepAlive !== false;
    const affix = tab.affix ?? tab.path === '/dashboard';

    set((state) => {
      const idx = state.visitedViews.findIndex((v) => v.path === tab.path);
      if (idx === -1) {
        return {
          visitedViews: [
            ...state.visitedViews,
            { path: tab.path, fullPath, name, title: tab.title, affix, keepAlive },
          ],
        };
      }
      const next = state.visitedViews.slice();
      next[idx] = { ...next[idx], fullPath, title: tab.title };
      return { visitedViews: next };
    });
  },

  delView: (path) => {
    const state = get();
    const idx = state.visitedViews.findIndex((v) => v.path === path);
    if (idx === -1 || state.visitedViews[idx].affix) return undefined;

    const removed = state.visitedViews[idx];
    const nextVisited = state.visitedViews.slice(0, idx).concat(state.visitedViews.slice(idx + 1));
    const nextRefresh = { ...state.refreshVersions };
    delete nextRefresh[removed.fullPath];

    set({ visitedViews: nextVisited, refreshVersions: nextRefresh });
    return nextVisited[Math.max(0, idx - 1)];
  },

  delOthers: (path) => {
    set((state) => {
      const nextVisited = state.visitedViews.filter((v) => v.affix || v.path === path);
      const allowedFullPaths = new Set(nextVisited.map((v) => v.fullPath));
      const nextRefresh: Record<string, number> = {};
      for (const [k, v] of Object.entries(state.refreshVersions)) {
        if (allowedFullPaths.has(k)) nextRefresh[k] = v;
      }
      return { visitedViews: nextVisited, refreshVersions: nextRefresh };
    });
  },

  delAll: () => {
    set({ visitedViews: [HOME_TAB], refreshVersions: {} });
  },

  triggerRefresh: (fullPath) => {
    set((state) => ({
      refreshVersions: {
        ...state.refreshVersions,
        [fullPath]: (state.refreshVersions[fullPath] ?? 0) + 1,
      },
    }));
  },

  reset: () => {
    get().delAll();
  },
}));
