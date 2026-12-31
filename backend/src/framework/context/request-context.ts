import { AsyncLocalStorage } from 'node:async_hooks';

export type AppLocale = 'zh-CN' | 'en-US';

export interface RequestContextStore {
  requestId: string;
  tenantId: number;
  locale: AppLocale;
  userId?: number;
  username?: string;
  deptId?: number;
  isPlatformAdmin?: boolean;
}

export const requestContext = new AsyncLocalStorage<RequestContextStore>();

export function resolveRequestLocale(acceptLanguage: string | undefined): AppLocale {
  if (!acceptLanguage) return 'zh-CN';
  const parts = acceptLanguage
    .toLowerCase()
    .split(',')
    .map((p) => p.split(';')[0]?.trim() ?? '')
    .filter(Boolean);
  for (const lang of parts) {
    if (lang.startsWith('zh')) return 'zh-CN';
    if (lang.startsWith('en')) return 'en-US';
  }
  return 'zh-CN';
}

export function getRequestContext(): RequestContextStore {
  return requestContext.getStore() ?? { requestId: 'system', tenantId: 1, locale: 'zh-CN' };
}

export function getCurrentTenantId(): number {
  return getRequestContext().tenantId;
}

export function getCurrentLocale(): AppLocale {
  return getRequestContext().locale;
}

export function tLocale(zh: string, en: string): string {
  return getCurrentLocale() === 'en-US' ? en : zh;
}

export function getCurrentUserId(): number | undefined {
  return getRequestContext().userId;
}

export function getCurrentUsername(): string {
  return getRequestContext().username ?? 'system';
}
