import axios, { type AxiosHeaderValue, type AxiosRequestConfig } from 'axios';
import { showErrorToast } from '@/utils/feedback';

export { showErrorToast };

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

function normalizeHeaders(
  headers: AxiosRequestConfig['headers']
): Record<string, AxiosHeaderValue | undefined> {
  if (!headers) return {};
  if (typeof (headers as { toJSON?: () => Record<string, AxiosHeaderValue> }).toJSON === 'function') {
    return { ...(headers as { toJSON: () => Record<string, AxiosHeaderValue> }).toJSON() };
  }
  return { ...(headers as Record<string, AxiosHeaderValue | undefined>) };
}

function getHeaderValue(headers: AxiosRequestConfig['headers'], name: string): string {
  if (!headers) return '';
  const record = headers as Record<string, unknown> & { get?: (key: string) => unknown };
  const val = record.get?.(name) ?? record[name] ?? record[name.toLowerCase()];
  return val === undefined || val === null ? '' : String(val);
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
      { navigateTo, getCurrentFullPath },
      { useAuthStore },
      { usePermissionStore },
      { useTagsViewStore },
      { useNotifyStore },
    ] = await Promise.all([
      import('@/router/navigation'),
      import('@/store/auth'),
      import('@/store/permission'),
      import('@/store/tagsView'),
      import('@/store/notify'),
    ]);
    useAuthStore.getState().clearLocalState();
    usePermissionStore.getState().reset();
    useTagsViewStore.getState().reset();
    useNotifyStore.getState().reset();
    const currentFullPath = getCurrentFullPath();
    const pathname = currentFullPath.split(/[?#]/, 1)[0];
    if (pathname !== '/login') {
      navigateTo(`/login?redirect=${encodeURIComponent(currentFullPath)}`, { replace: true });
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
      let authStoreModule: typeof import('@/store/auth') | null = null;
      try {
        authStoreModule = await import('@/store/auth');
      } catch {
        // store may not be ready in isolated environments
      }
      if (localStorage.getItem('refreshToken') !== refreshToken) {
        resolveRefreshWaiters({ status: 'stale' });
        return { status: 'stale' };
      }
      if (authStoreModule) {
        authStoreModule.useAuthStore.getState().setTokens(body.data);
      } else {
        localStorage.setItem('accessToken', body.data.accessToken);
        localStorage.setItem('refreshToken', body.data.refreshToken);
        localStorage.setItem('expiresTime', String(body.data.expiresTime));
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
  if (token && !getHeaderValue(config.headers, 'Authorization')) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (!getHeaderValue(config.headers, 'tenant-id')) {
    config.headers['tenant-id'] = tenantId;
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
      return Promise.reject(new BizApiError(payload.code, payload.msg || '操作失败'));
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

    const authHeader = getHeaderValue(originalConfig?.headers, 'Authorization');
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
        const nextHeaders = normalizeHeaders(originalConfig.headers);
        delete nextHeaders.authorization;
        nextHeaders.Authorization = `Bearer ${refreshResult.token}`;
        originalConfig.headers = nextHeaders;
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

// Orval mutator receives paths prefixed with /admin-api from OpenAPI; strip duplicate prefix safely.
export async function orvalMutator<T>(config: AxiosRequestConfig, options?: AxiosRequestConfig): Promise<T> {
  const merged: AxiosRequestConfig = {
    ...config,
    ...options,
    headers: {
      ...normalizeHeaders(config.headers),
      ...normalizeHeaders(options?.headers),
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

export async function downloadBlob(
  url: string,
  params: Record<string, unknown> | undefined,
  fallbackName: string
): Promise<void> {
  const requestUrl = url.startsWith('/admin-api/') ? url.slice('/admin-api'.length) : url;
  const res = await rawClient.get<Blob>(requestUrl, { params, responseType: 'blob' });
  const contentType = String(res.headers['content-type'] ?? '');
  if (contentType.includes('application/json')) {
    const text = await res.data.text();
    let exportError: string | null = null;
    try {
      const parsed = JSON.parse(text) as ApiEnvelope<unknown>;
      if (parsed && typeof parsed.code === 'number' && parsed.code !== 0) {
        exportError = parsed.msg || '导出失败';
      }
    } catch {
      // ignore non-JSON payload
    }
    if (exportError !== null) {
      showErrorToast(exportError);
      throw new Error(exportError);
    }
  }
  const disposition = String(res.headers['content-disposition'] ?? '');
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  const plainMatch = /filename="?([^";]+)"?/i.exec(disposition);
  let filename = fallbackName;
  if (utf8Match?.[1]) {
    try {
      filename = decodeURIComponent(utf8Match[1]);
    } catch {
      filename = utf8Match[1];
    }
  } else if (plainMatch?.[1]) {
    filename = plainMatch[1];
  }
  const blobUrl = URL.createObjectURL(res.data);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(blobUrl);
}

export async function uploadMultipart<T>(
  url: string,
  file: File,
  params?: Record<string, string>
): Promise<T> {
  const requestUrl = url.startsWith('/admin-api/') ? url.slice('/admin-api'.length) : url;
  const formData = new FormData();
  formData.append('file', file);
  const res = await rawClient.post<ApiEnvelope<T>>(requestUrl, formData, {
    params,
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data.data;
}
