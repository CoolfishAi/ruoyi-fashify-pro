import type { NavigateFunction } from 'react-router-dom';

let navigatorFn: NavigateFunction | null = null;

export function registerNavigator(fn: NavigateFunction): void {
  navigatorFn = fn;
}

export function navigateTo(to: string, options?: { replace?: boolean }): void {
  if (navigatorFn) {
    navigatorFn(to, options);
    return;
  }
  if (typeof window !== 'undefined') {
    if (options?.replace) {
      window.location.replace(to);
    } else {
      window.location.assign(to);
    }
  }
}

export function getCurrentFullPath(): string {
  if (typeof window === 'undefined') return '/';
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

export function resolveSafeRedirect(search: string): string {
  const rawRedirect = new URLSearchParams(search).get('redirect');
  if (
    rawRedirect &&
    rawRedirect.startsWith('/') &&
    !rawRedirect.startsWith('//') &&
    !rawRedirect.startsWith('/\\') &&
    !/^\/login(?:[?#]|$)/.test(rawRedirect)
  ) {
    return rawRedirect;
  }
  return '/dashboard';
}
