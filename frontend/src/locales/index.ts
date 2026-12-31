import { createI18n } from 'vue-i18n';
import enUS from './en-US';
import zhCN from './zh-CN';

export type AppLocale = 'zh-CN' | 'en-US';

export function resolveInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh-CN';
  const stored = localStorage.getItem('app.locale');
  return stored === 'en-US' ? 'en-US' : 'zh-CN';
}

export const i18n = createI18n({
  legacy: false,
  locale: resolveInitialLocale(),
  fallbackLocale: 'zh-CN',
  messages: {
    'zh-CN': zhCN,
    'en-US': enUS,
  },
});

export function setI18nLocale(locale: AppLocale) {
  i18n.global.locale.value = locale;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}
