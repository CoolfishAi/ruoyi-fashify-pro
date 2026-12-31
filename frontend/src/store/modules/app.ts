import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { type AppLocale, resolveInitialLocale, setI18nLocale } from '@/locales';

export type ComponentSize = 'default' | 'small' | 'large';

export const THEME_COLORS = [
  { name: '天空蓝', value: '#2563eb' },
  { name: '翡翠绿', value: '#059669' },
  { name: '靛蓝紫', value: '#4f46e5' },
  { name: '琥珀橙', value: '#d97706' },
  { name: '玫瑰红', value: '#e11d48' },
] as const;

export const useAppStore = defineStore('app', () => {
  const collapsed = ref(localStorage.getItem('app.collapsed') === 'true');
  const isMobile = ref(typeof window !== 'undefined' ? window.innerWidth < 768 : false);
  const mobileDrawerOpen = ref(false);
  const dark = ref(localStorage.getItem('app.dark') === 'true');
  const primaryColor = ref(localStorage.getItem('app.primaryColor') || '#2563eb');
  const size = ref<ComponentSize>((localStorage.getItem('app.size') as ComponentSize) || 'default');
  const locale = ref<AppLocale>(resolveInitialLocale());
  const showTagsView = ref(localStorage.getItem('app.showTagsView') !== 'false');
  const settingsOpen = ref(false);
  const commandOpen = ref(false);

  function applyTheme() {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', dark.value);
    document.documentElement.style.setProperty('--el-color-primary', primaryColor.value);
  }

  watch(dark, (v) => {
    localStorage.setItem('app.dark', String(v));
    applyTheme();
  });

  watch(primaryColor, (v) => {
    localStorage.setItem('app.primaryColor', v);
    applyTheme();
  });

  watch(collapsed, (v) => {
    localStorage.setItem('app.collapsed', String(v));
  });

  watch(size, (v) => {
    localStorage.setItem('app.size', v);
  });

  watch(locale, (v) => {
    localStorage.setItem('app.locale', v);
    setI18nLocale(v);
  });

  watch(showTagsView, (v) => {
    localStorage.setItem('app.showTagsView', String(v));
  });

  function toggleLocale() {
    locale.value = locale.value === 'zh-CN' ? 'en-US' : 'zh-CN';
  }

  function toggleSidebar() {
    if (isMobile.value) {
      mobileDrawerOpen.value = !mobileDrawerOpen.value;
    } else {
      collapsed.value = !collapsed.value;
    }
  }

  function syncViewport() {
    const mobile = window.innerWidth < 768;
    isMobile.value = mobile;
    if (!mobile) mobileDrawerOpen.value = false;
  }

  applyTheme();
  setI18nLocale(locale.value);

  return {
    collapsed,
    isMobile,
    mobileDrawerOpen,
    dark,
    primaryColor,
    size,
    locale,
    showTagsView,
    settingsOpen,
    commandOpen,
    toggleLocale,
    toggleSidebar,
    syncViewport,
    applyTheme,
  };
});
