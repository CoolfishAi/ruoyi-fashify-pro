import axios from 'axios';
import { ElMessage } from 'element-plus';

export const request = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/admin-api',
  timeout: 15000,
});

request.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  const tenantId = localStorage.getItem('tenantId') || '1';
  if (token) {
    config.headers.Authorization = 'Bearer ' + token;
  }
  config.headers['tenant-id'] = tenantId;
  return config;
});

request.interceptors.response.use(
  (response) => {
    const res = response.data;
    if (res && typeof res.code === 'number') {
      if (res.code === 0) return res.data;
      ElMessage.error(res.msg || '请求失败');
      return Promise.reject(new Error(res.msg || 'Error'));
    }
    return res;
  },
  (error) => {
    const status = error.response?.status;
    if (status === 401) {
      localStorage.removeItem('accessToken');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    ElMessage.error(error.response?.data?.msg || error.message || '网络异常');
    return Promise.reject(error);
  }
);

export default request;
