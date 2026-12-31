import { useEffect, type ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

vi.mock('@ant-design/pro-components', () => ({
  ProLayout: ({ children }: { children?: ReactNode }) => (
    <div data-testid="pro-layout">{children}</div>
  ),
}));

const apiMocks = vi.hoisted(() => ({
  getAdminApiSystemAuthGetPermissionInfo: vi.fn(),
  getAdminApiSystemAuthCaptcha: vi.fn(),
  getAdminApiSystemTenantGetIdByDomain: vi.fn(),
  getAdminApiSystemTenantSimpleList: vi.fn(),
  postAdminApiSystemAuthLogin: vi.fn(),
  postAdminApiSystemAuthLogout: vi.fn(),
  getAdminApiSystemNotifyMyList: vi.fn(),
  getAdminApiSystemNotifyUnreadCount: vi.fn(),
  postAdminApiSystemNotifySseTicket: vi.fn(),
  putAdminApiSystemNotifyMarkRead: vi.fn(),
  putAdminApiSystemNotifyMarkAllRead: vi.fn(),
  getAdminApiInfraMonitorOverview: vi.fn(),
  getAdminApiSystemUserProfile: vi.fn(),
  putAdminApiSystemUserProfile: vi.fn(),
  putAdminApiSystemUserProfilePassword: vi.fn(),
}));

vi.mock('@/api', async () => {
  const { BizApiError } = await vi.importActual<typeof import('@/utils/request')>('@/utils/request');
  return {
    ...apiMocks,
    BizApiError,
    unwrapApi: async <T,>(promise: Promise<{ data: T | null }>): Promise<T> => {
      const res = await promise;
      if (res.data === null || res.data === undefined) {
        throw new Error('接口返回空数据');
      }
      return res.data;
    },
  };
});

import { AppRoutes } from '@/router';
import { useAuthStore } from '@/store/auth';
import { useNotifyStore } from '@/store/notify';
import { usePermissionStore } from '@/store/permission';
import { useTagsViewStore } from '@/store/tagsView';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function LocationProbe({ history }: { history?: string[] }) {
  const location = useLocation();
  const full = `${location.pathname}${location.search}`;
  useEffect(() => {
    history?.push(full);
  }, [history, full]);
  return <div data-testid="location">{full}</div>;
}

describe('Task 4 router guards', () => {
  beforeAll(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    if (typeof globalThis.ResizeObserver === 'undefined') {
      class MockResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
      vi.stubGlobal('ResizeObserver', MockResizeObserver);
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useAuthStore.getState().clearLocalState();
    usePermissionStore.getState().reset();
    useTagsViewStore.getState().reset();
    useNotifyStore.getState().reset();

    apiMocks.getAdminApiSystemTenantGetIdByDomain.mockRejectedValue(new Error('not mapped'));
    apiMocks.getAdminApiSystemTenantSimpleList.mockResolvedValue({
      data: [{ id: 1, name: '默认租户' }],
    });
    apiMocks.getAdminApiSystemAuthCaptcha.mockResolvedValue({
      data: { enabled: false, captchaId: '', svg: '' },
    });
    apiMocks.getAdminApiSystemNotifyMyList.mockResolvedValue({
      data: { list: [], total: 0 },
    });
    apiMocks.getAdminApiSystemNotifyUnreadCount.mockResolvedValue({ data: 0 });
    apiMocks.postAdminApiSystemNotifySseTicket.mockRejectedValue(new Error('disabled in test'));
    apiMocks.getAdminApiInfraMonitorOverview.mockResolvedValue({
      data: {
        counts: { users: 1, roles: 1, tenants: 1, configs: 1, files: 0, jobs: 0, onlineUsers: 1 },
        recentLogs: [],
        trend: [],
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('redirects unauthenticated visit to /login?redirect=<encodedFullPath>', async () => {
    render(
      <MemoryRouter initialEntries={['/infra/monitor?tab=1']}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe(
        '/login?redirect=%2Finfra%2Fmonitor%3Ftab%3D1'
      );
    });
    expect(screen.getByText('RuoYi-Fastify-Pro')).toBeTruthy();
  });

  it('fetches permission info once while loaded=false and shows spinner instead of 404', async () => {
    localStorage.setItem('accessToken', 'valid-token');
    useAuthStore.getState().setTokens({
      accessToken: 'valid-token',
      refreshToken: 'valid-refresh',
      expiresTime: Date.now() + 60_000,
    });

    const deferred = createDeferred<{
      data: {
        user: {
          id: number;
          username: string;
          nickname: string;
          avatar: string;
          deptId: number;
          tenantId: number;
          isPlatformAdmin: boolean;
        };
        roles: string[];
        permissions: string[];
        menus: Array<{
          id: number;
          name: string;
          permission: string;
          type: number;
          path: string;
          component: string;
        }>;
      };
    }>();
    apiMocks.getAdminApiSystemAuthGetPermissionInfo.mockReturnValue(deferred.promise);

    const { container } = render(
      <MemoryRouter initialEntries={['/infra/monitor?tab=1']}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(apiMocks.getAdminApiSystemAuthGetPermissionInfo).toHaveBeenCalledTimes(1);
    });
    expect(container.querySelector('.ant-spin')).not.toBeNull();
    expect(screen.queryByText('页面不存在')).toBeNull();
    expect(screen.getByTestId('location').textContent).toBe('/infra/monitor?tab=1');

    // Cleanly resolve deferred request to avoid dangling async updates
    deferred.resolve({
      data: {
        user: {
          id: 1,
          username: 'admin',
          nickname: '超级管理员',
          avatar: '',
          deptId: 1,
          tenantId: 1,
          isPlatformAdmin: true,
        },
        roles: ['super_admin'],
        permissions: ['*:*:*'],
        menus: [
          {
            id: 10,
            name: '系统监控',
            permission: 'infra:monitor:query',
            type: 2,
            path: '/infra/monitor',
            component: 'infra/monitor/index',
          },
        ],
      },
    });

    await waitFor(() => {
      expect(usePermissionStore.getState().loaded).toBe(true);
    });
  });

  it('redirects authenticated visit with missing menu permission to /403', async () => {
    localStorage.setItem('accessToken', 'valid-token');
    useAuthStore.getState().setTokens({
      accessToken: 'valid-token',
      refreshToken: 'valid-refresh',
      expiresTime: Date.now() + 60_000,
    });
    useAuthStore.getState().setUser({
      id: 2,
      username: 'viewer',
      nickname: '普通用户',
      avatar: '',
      deptId: 1,
      tenantId: 1,
      isPlatformAdmin: false,
    });
    usePermissionStore.setState({
      loaded: true,
      roles: ['viewer'],
      permissions: ['system:user:query'],
      menus: [
        {
          id: 10,
          name: '系统监控',
          permission: 'infra:monitor:query',
          type: 2,
          path: '/infra/monitor',
          component: 'infra/monitor/index',
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/infra/monitor']}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/403');
    });
    expect(screen.getByText('无权访问当前页面')).toBeTruthy();
  });

  it('completes login permission fetch and navigates directly to ?redirect without bouncing to /dashboard', async () => {
    const visited: string[] = [];
    apiMocks.postAdminApiSystemAuthLogin.mockResolvedValue({
      data: {
        accessToken: 'fresh-token',
        refreshToken: 'fresh-refresh',
        expiresTime: Date.now() + 60_000,
      },
    });

    const permDeferred = createDeferred<{
      data: {
        user: {
          id: number;
          username: string;
          nickname: string;
          avatar: string;
          deptId: number;
          tenantId: number;
          isPlatformAdmin: boolean;
        };
        roles: string[];
        permissions: string[];
        menus: Array<{
          id: number;
          name: string;
          permission: string;
          type: number;
          path: string;
          component: string;
        }>;
      };
    }>();
    apiMocks.getAdminApiSystemAuthGetPermissionInfo.mockReturnValue(permDeferred.promise);

    render(
      <MemoryRouter initialEntries={['/login?redirect=%2Finfra%2Fmonitor%3Ftab%3D1']}>
        <AppRoutes />
        <LocationProbe history={visited} />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText('请输入用户名'), { target: { value: 'admin' } });
    fireEvent.change(screen.getByPlaceholderText('请输入密码'), { target: { value: 'admin123' } });
    fireEvent.click(screen.getByRole('button', { name: /登\s*录/ }));

    await waitFor(() => {
      expect(apiMocks.getAdminApiSystemAuthGetPermissionInfo).toHaveBeenCalledTimes(1);
    });
    expect(useAuthStore.getState().accessToken).toBe('fresh-token');
    expect(screen.getByTestId('location').textContent).toBe(
      '/login?redirect=%2Finfra%2Fmonitor%3Ftab%3D1'
    );
    expect(screen.getByPlaceholderText('请输入用户名')).toBeTruthy();

    permDeferred.resolve({
      data: {
        user: {
          id: 1,
          username: 'admin',
          nickname: '超级管理员',
          avatar: '',
          deptId: 1,
          tenantId: 1,
          isPlatformAdmin: true,
        },
        roles: ['super_admin'],
        permissions: ['*:*:*'],
        menus: [
          {
            id: 10,
            name: '系统监控',
            permission: 'infra:monitor:query',
            type: 2,
            path: '/infra/monitor',
            component: 'infra/monitor/index',
          },
        ],
      },
    });

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/infra/monitor?tab=1');
    });
    expect(visited).not.toContain('/dashboard');
  });

  it('clears tokens and preserves /login?redirect when fetchPermissionInfo fails during login', async () => {
    apiMocks.postAdminApiSystemAuthLogin.mockResolvedValue({
      data: {
        accessToken: 'temp-token',
        refreshToken: 'temp-refresh',
        expiresTime: Date.now() + 60_000,
      },
    });
    apiMocks.getAdminApiSystemAuthGetPermissionInfo.mockRejectedValue(new Error('perm failed'));

    render(
      <MemoryRouter initialEntries={['/login?redirect=%2Finfra%2Fmonitor%3Ftab%3D1']}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText('请输入用户名'), { target: { value: 'admin' } });
    fireEvent.change(screen.getByPlaceholderText('请输入密码'), { target: { value: 'admin123' } });
    fireEvent.click(screen.getByRole('button', { name: /登\s*录/ }));

    await waitFor(() => {
      expect(apiMocks.getAdminApiSystemAuthGetPermissionInfo).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(useAuthStore.getState().accessToken).toBe('');
    });
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(usePermissionStore.getState().loaded).toBe(false);
    expect(screen.getByTestId('location').textContent).toBe(
      '/login?redirect=%2Finfra%2Fmonitor%3Ftab%3D1'
    );
  });

  it('redirects already-authenticated user visiting /login directly to /dashboard or safe ?redirect', async () => {
    localStorage.setItem('accessToken', 'persisted-token');
    useAuthStore.getState().setTokens({
      accessToken: 'persisted-token',
      refreshToken: 'persisted-refresh',
      expiresTime: Date.now() + 60_000,
    });
    expect(usePermissionStore.getState().loaded).toBe(false);
    expect(useAuthStore.getState().authenticating).toBe(false);

    apiMocks.getAdminApiSystemAuthGetPermissionInfo.mockResolvedValue({
      data: {
        user: {
          id: 1,
          username: 'admin',
          nickname: '超级管理员',
          avatar: '',
          deptId: 1,
          tenantId: 1,
          isPlatformAdmin: true,
        },
        roles: ['super_admin'],
        permissions: ['*:*:*'],
        menus: [
          {
            id: 10,
            name: '系统监控',
            permission: 'infra:monitor:query',
            type: 2,
            path: '/infra/monitor',
            component: 'infra/monitor/index',
          },
        ],
      },
    });

    const firstRender = render(
      <MemoryRouter initialEntries={['/login']}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/dashboard');
    });
    firstRender.unmount();

    usePermissionStore.getState().reset();
    render(
      <MemoryRouter initialEntries={['/login?redirect=%2Finfra%2Fmonitor']}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/infra/monitor');
    });
  });
});
