import axios, { type AxiosRequestConfig } from 'axios';
import { ElMessage } from 'element-plus';

export interface ApiEnvelope<T = unknown> {
  code: number;
  data: T;
  msg: string;
}

export interface PageData<T = unknown> {
  list: T[];
  total: number;
}

export class BizApiError extends Error {
  constructor(
    public readonly code: number,
    message: string
  ) {
    super(message);
    this.name = 'BizApiError';
  }
}

const baseURL = import.meta.env.VITE_API_BASE_URL || '/admin-api';

const rawClient = axios.create({
  baseURL,
  timeout: 20000,
});

const recentToastTimestamps = new Map<string, number>();

export function showErrorToast(message: string) {
  const now = Date.now();
  const prev = recentToastTimestamps.get(message) ?? 0;
  if (now - prev < 1500) return;
  recentToastTimestamps.set(message, now);
  ElMessage.error(message);
}

type RefreshResult =
  | { status: 'ok'; token: string }
  | { status: 'stale' }
  | { status: 'failed' };

let isRefreshing = false;
let isRedirecting401 = false;
let refreshWaiters: Array<(result: RefreshResult) => void> = [];

function resolveRefreshWaiters(result: RefreshResult) {
  for (const waiter of refreshWaiters) waiter(result);
  refreshWaiters = [];
}

async function handleUnauthorizedRedirect() {
  if (isRedirecting401) return;
  isRedirecting401 = true;
  localStorage.removeItem('accessToken');
  localStorage.removeItem('refreshToken');
  localStorage.removeItem('expiresTime');
  showErrorToast('登录已过期，请重新登录');
  try {
    const [
      { default: router, resetDynamicRoutes },
      { useAuthStore },
      { usePermissionStore },
      { useTagsViewStore },
      { useNotifyStore },
    ] = await Promise.all([
      import('@/router'),
      import('@/store/modules/auth'),
      import('@/store/modules/permission'),
      import('@/store/modules/tagsView'),
      import('@/store/modules/notify'),
    ]);
    useAuthStore().clearLocalState();
    usePermissionStore().reset();
    useTagsViewStore().reset();
    useNotifyStore().reset();
    resetDynamicRoutes();
    const current = router.currentRoute.value;
    if (current.path !== '/login') {
      await router.replace({ path: '/login', query: { redirect: current.fullPath } });
    }
  } finally {
    setTimeout(() => {
      isRedirecting401 = false;
    }, 800);
  }
}

async function attemptTokenRefresh(): Promise<RefreshResult> {
  const refreshToken = localStorage.getItem('refreshToken');
  if (!refreshToken) return { status: 'failed' };

  if (isRefreshing) {
    return new Promise((resolve) => refreshWaiters.push(resolve));
  }

  isRefreshing = true;
  try {
    const res = await axios.post<ApiEnvelope<{ accessToken: string; refreshToken: string; expiresTime: number }>>(
      `${baseURL}/system/auth/refresh-token`,
      { refreshToken },
      { headers: { 'tenant-id': localStorage.getItem('tenantId') || '1' } }
    );
    const body = res.data;
    if (body.code === 0 && body.data?.accessToken) {
      if (localStorage.getItem('refreshToken') !== refreshToken) {
        resolveRefreshWaiters({ status: 'stale' });
        return { status: 'stale' };
      }
      localStorage.setItem('accessToken', body.data.accessToken);
      localStorage.setItem('refreshToken', body.data.refreshToken);
      localStorage.setItem('expiresTime', String(body.data.expiresTime));
      try {
        const { useAuthStore } = await import('@/store/modules/auth');
        useAuthStore().setTokens(body.data);
      } catch {
        // store may not be initialized outside Pinia context
      }
      const okResult: RefreshResult = { status: 'ok', token: body.data.accessToken };
      resolveRefreshWaiters(okResult);
      return okResult;
    }
    const failResult: RefreshResult =
      localStorage.getItem('refreshToken') !== refreshToken ? { status: 'stale' } : { status: 'failed' };
    resolveRefreshWaiters(failResult);
    return failResult;
  } catch {
    const failResult: RefreshResult =
      localStorage.getItem('refreshToken') !== refreshToken ? { status: 'stale' } : { status: 'failed' };
    resolveRefreshWaiters(failResult);
    return failResult;
  } finally {
    isRefreshing = false;
  }
}

rawClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  const tenantId = localStorage.getItem('tenantId') || '1';
  const locale = localStorage.getItem('app.locale') || 'zh-CN';
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (!config.headers['tenant-id']) {
    config.headers['tenant-id'] = tenantId;
  }
  if (!config.headers['Accept-Language']) {
    config.headers['Accept-Language'] = locale;
  }
  return config;
});

rawClient.interceptors.response.use(
  (response) => {
    if (response.config.responseType === 'blob' || response.config.responseType === 'arraybuffer') {
      return response;
    }
    const payload = response.data as ApiEnvelope<unknown>;
    if (payload && typeof payload.code === 'number') {
      if (payload.code === 0) return response;
      if (payload.code !== 1002000007) {
        showErrorToast(payload.msg || '操作失败');
      }
      return Promise.reject(new BizApiError(payload.code, payload.msg || 'Business Error'));
    }
    return response;
  },
  async (error) => {
    if (axios.isCancel(error)) {
      return Promise.reject(error);
    }

    const status = error.response?.status as number | undefined;
    const originalConfig = error.config as (AxiosRequestConfig & { _retried?: boolean }) | undefined;
    const url = originalConfig?.url ?? '';

    const rawHeaders = originalConfig?.headers as
      | (Record<string, unknown> & { get?: (name: string) => unknown })
      | undefined;
    const authHeader = String(
      rawHeaders?.get?.('Authorization') ?? rawHeaders?.Authorization ?? rawHeaders?.authorization ?? ''
    );
    const sentToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';

    if (
      status === 401 &&
      originalConfig &&
      !originalConfig._retried &&
      !url.includes('/system/auth/login') &&
      !url.includes('/system/auth/refresh-token')
    ) {
      originalConfig._retried = true;
      const latestToken = localStorage.getItem('accessToken') || '';
      const refreshResult: RefreshResult =
        latestToken && sentToken && latestToken !== sentToken
          ? { status: 'ok', token: latestToken }
          : !latestToken && sentToken
            ? { status: 'stale' }
            : await attemptTokenRefresh();
      if (refreshResult.status === 'ok') {
        originalConfig.headers = {
          ...(originalConfig.headers ?? {}),
          Authorization: `Bearer ${refreshResult.token}`,
        };
        return rawClient.request(originalConfig);
      }
      if (refreshResult.status === 'failed') {
        await handleUnauthorizedRedirect();
      }
      return Promise.reject(error);
    }

    if (status === 401) {
      const currentToken = localStorage.getItem('accessToken') || '';
      const sessionChangedOrCleared = Boolean(sentToken) && currentToken !== sentToken;
      if (!sessionChangedOrCleared) {
        await handleUnauthorizedRedirect();
      }
    } else if (status === 403) {
      showErrorToast(error.response?.data?.msg || '无权限执行该操作');
    } else {
      showErrorToast(error.response?.data?.msg || error.message || '网络异常');
    }
    return Promise.reject(error);
  }
);

export async function apiRequest<T>(config: AxiosRequestConfig, options?: AxiosRequestConfig): Promise<T> {
  const res = await rawClient.request<ApiEnvelope<T>>({ ...config, ...options });
  return res.data.data;
}

// Orval mutator receives paths prefixed with /admin-api from OpenAPI; strip duplicate prefix safely
export async function orvalMutator<T>(config: AxiosRequestConfig, options?: AxiosRequestConfig): Promise<T> {
  const merged: AxiosRequestConfig = {
    ...config,
    ...options,
    headers: {
      ...(config.headers ?? {}),
      ...(options?.headers ?? {}),
    },
  };
  if (merged.url && merged.url.startsWith('/admin-api/')) {
    merged.url = merged.url.slice('/admin-api'.length);
  } else if (merged.url === '/health') {
    merged.baseURL = '';
  }
  const res = await rawClient.request<T>(merged);
  return res.data;
}

export async function downloadBlob(url: string, params: Record<string, unknown> | undefined, fallbackName: string) {
  const res = await rawClient.get<Blob>(url, { params, responseType: 'blob' });
  const contentType = String(res.headers['content-type'] ?? '');
  if (contentType.includes('application/json')) {
    const text = await res.data.text();
    try {
      const parsed = JSON.parse(text) as ApiEnvelope<unknown>;
      if (parsed && typeof parsed.code === 'number' && parsed.code !== 0) {
        showErrorToast(parsed.msg || '导出失败');
        throw new Error(parsed.msg || 'Export Error');
      }
    } catch (err) {
      if (err instanceof Error && err.message !== 'Unexpected end of JSON input') {
        throw err;
      }
    }
  }
  const disposition = String(res.headers['content-disposition'] ?? '');
  const match = /filename="?([^"]+)"?/i.exec(disposition);
  const filename = match?.[1] ?? fallbackName;
  const blobUrl = URL.createObjectURL(res.data);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(blobUrl);
}

export async function uploadMultipart<T>(url: string, file: File, params?: Record<string, string>) {
  const formData = new FormData();
  formData.append('file', file);
  const res = await rawClient.post<ApiEnvelope<T>>(url, formData, {
    params,
    timeout: 120_000,
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data.data;
}

export const http = {
  get: <T>(url: string, params?: Record<string, unknown>, config?: AxiosRequestConfig) =>
    apiRequest<T>({ url, method: 'GET', params, ...config }),
  post: <T>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    apiRequest<T>({ url, method: 'POST', data, ...config }),
  put: <T>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    apiRequest<T>({ url, method: 'PUT', data, ...config }),
  delete: <T>(url: string, params?: Record<string, unknown>, config?: AxiosRequestConfig) =>
    apiRequest<T>({ url, method: 'DELETE', params, ...config }),
};

export default http;
