import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContextStore {
  requestId: string;
  tenantId: number;
  userId?: number;
  username?: string;
  deptId?: number;
  isPlatformAdmin?: boolean;
}

export const requestContext = new AsyncLocalStorage<RequestContextStore>();

export function getRequestContext(): RequestContextStore {
  return requestContext.getStore() ?? { requestId: 'system', tenantId: 1 };
}

export function getCurrentTenantId(): number {
  return getRequestContext().tenantId;
}

export function getCurrentUserId(): number | undefined {
  return getRequestContext().userId;
}

export function getCurrentUsername(): string {
  return getRequestContext().username ?? 'system';
}
