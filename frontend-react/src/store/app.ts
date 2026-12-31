import { create } from 'zustand';

export type AppLayoutMode = 'mix' | 'side' | 'top';
export type AppComponentSize = 'small' | 'middle' | 'large';

export const THEME_COLORS = [
  { name: '拂晓蓝', value: '#1677ff' },
  { name: '天空蓝', value: '#2563eb' },
  { name: '翡翠绿', value: '#059669' },
  { name: '靛蓝紫', value: '#4f46e5' },
  { name: '琥珀橙', value: '#d97706' },
  { name: '玫瑰红', value: '#e11d48' },
] as const;

const DEFAULT_PRIMARY_COLOR = '#1677ff';

function readStoredSize(): AppComponentSize {
  if (typeof localStorage === 'undefined') return 'middle';
  const raw = localStorage.getItem('app.size');
  if (raw === 'small' || raw === 'middle' || raw === 'large') return raw;
  if (raw === 'default') {
    localStorage.setItem('app.size', 'middle');
  }
  return 'middle';
}

function readStoredLayout(): AppLayoutMode {
  if (typeof localStorage === 'undefined') return 'mix';
  const raw = localStorage.getItem('app.layout');
  if (raw === 'mix' || raw === 'side' || raw === 'top') return raw;
  return 'mix';
}

function syncThemeToDom(dark: boolean, primaryColor: string) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.setProperty('--ant-color-primary', primaryColor);
}

export interface AppState {
  collapsed: boolean;
  dark: boolean;
  primaryColor: string;
  size: AppComponentSize;
  layout: AppLayoutMode;
  showTagsView: boolean;
  settingsOpen: boolean;
  commandOpen: boolean;
  setCollapsed: (collapsed: boolean) => void;
  toggleCollapsed: () => void;
  setDark: (dark: boolean) => void;
  toggleDark: () => void;
  setPrimaryColor: (primaryColor: string) => void;
  setSize: (size: AppComponentSize) => void;
  setLayout: (layout: AppLayoutMode) => void;
  setShowTagsView: (showTagsView: boolean) => void;
  setSettingsOpen: (settingsOpen: boolean) => void;
  setCommandOpen: (commandOpen: boolean) => void;
  applyTheme: () => void;
}

const initialDark = typeof localStorage !== 'undefined' && localStorage.getItem('app.dark') === 'true';
const initialPrimaryColor =
  (typeof localStorage !== 'undefined' && localStorage.getItem('app.primaryColor')) || DEFAULT_PRIMARY_COLOR;

export const useAppStore = create<AppState>((set, get) => ({
  collapsed: typeof localStorage !== 'undefined' && localStorage.getItem('app.collapsed') === 'true',
  dark: initialDark,
  primaryColor: initialPrimaryColor,
  size: readStoredSize(),
  layout: readStoredLayout(),
  showTagsView: typeof localStorage === 'undefined' || localStorage.getItem('app.showTagsView') !== 'false',
  settingsOpen: false,
  commandOpen: false,

  setCollapsed: (collapsed) => {
    localStorage.setItem('app.collapsed', String(collapsed));
    set({ collapsed });
  },

  toggleCollapsed: () => {
    get().setCollapsed(!get().collapsed);
  },

  setDark: (dark) => {
    localStorage.setItem('app.dark', String(dark));
    syncThemeToDom(dark, get().primaryColor);
    set({ dark });
  },

  toggleDark: () => {
    get().setDark(!get().dark);
  },

  setPrimaryColor: (primaryColor) => {
    localStorage.setItem('app.primaryColor', primaryColor);
    syncThemeToDom(get().dark, primaryColor);
    set({ primaryColor });
  },

  setSize: (size) => {
    localStorage.setItem('app.size', size);
    set({ size });
  },

  setLayout: (layout) => {
    localStorage.setItem('app.layout', layout);
    set({ layout });
  },

  setShowTagsView: (showTagsView) => {
    localStorage.setItem('app.showTagsView', String(showTagsView));
    set({ showTagsView });
  },

  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

  setCommandOpen: (commandOpen) => set({ commandOpen }),

  applyTheme: () => {
    syncThemeToDom(get().dark, get().primaryColor);
  },
}));

syncThemeToDom(initialDark, initialPrimaryColor);
