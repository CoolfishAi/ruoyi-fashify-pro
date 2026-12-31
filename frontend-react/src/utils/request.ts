import axios, { type AxiosRequestConfig } from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || '/admin-api';

const rawClient = axios.create({
  baseURL,
  timeout: 20000,
});

// Minimal stub for Task 1 scaffold; full auth/refresh/toast interceptors are added in Task 2.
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
