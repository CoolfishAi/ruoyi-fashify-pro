import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios, { AxiosError, AxiosHeaders, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';

const apiMocks = vi.hoisted(() => ({
  postAdminApiSystemAuthLogout: vi.fn(),
  getAdminApiSystemAuthGetPermissionInfo: vi.fn(),
  getAdminApiSystemDictDataListByType: vi.fn(),
  getAdminApiSystemNotifyMyList: vi.fn(),
  getAdminApiSystemNotifyUnreadCount: vi.fn(),
  putAdminApiSystemNotifyMarkRead: vi.fn(),
  putAdminApiSystemNotifyMarkAllRead: vi.fn(),
  postAdminApiSystemNotifySseTicket: vi.fn(),
}));

vi.mock('@/api', () => ({
  ...apiMocks,
  unwrapApi: async <T>(promise: Promise<{ data: T | null }>): Promise<T> => {
    const res = await promise;
    if (res.data === null || res.data === undefined) {
      throw new Error('接口返回空数据');
    }
    return res.data;
  },
}));

class MockEventSource {
  static instances: MockEventSource[] = [];
  url: string;
  listeners = new Map<string, Array<(evt: Event) => void>>();
  onerror: ((evt: Event) => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (evt: Event) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  emit(type: string, data?: unknown) {
    const list = this.listeners.get(type) ?? [];
    const evt =
      data !== undefined
        ? (new MessageEvent(type, { data: JSON.stringify(data) }) as Event)
        : new Event(type);
    for (const fn of list) fn(evt);
  }

  triggerError() {
    this.onerror?.(new Event('error'));
  }

  close() {
    this.closed = true;
  }
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMockFeedback() {
  return {
    message: {
      info: vi.fn(),
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      loading: vi.fn(),
      open: vi.fn(),
      destroy: vi.fn(),
    },
    notification: {
      info: vi.fn(),
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      open: vi.fn(),
      destroy: vi.fn(),
    },
    modal: {
      info: vi.fn(),
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      confirm: vi.fn(),
    },
  };
}

describe('Task 2 runtime: feedback, format, stores, and request client', () => {
  const originalEventSource = globalThis.EventSource;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    document.documentElement.className = '';
    document.documentElement.removeAttribute('style');
    MockEventSource.instances = [];
    vi.stubGlobal('EventSource', MockEventSource);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (originalEventSource) {
      vi.stubGlobal('EventSource', originalEventSource);
    } else {
      vi.unstubAllGlobals();
    }
  });

  it('useAppStore normalizes legacy app.size="default" to "middle", persists dark, and toggles html.dark', async () => {
    vi.resetModules();
    localStorage.setItem('app.size', 'default');
    const { THEME_COLORS, useAppStore } = await import('@/store/app');

    expect(THEME_COLORS.map((c) => c.value)).toEqual(
      expect.arrayContaining(['#1677ff', '#2563eb', '#059669', '#4f46e5', '#d97706', '#e11d48'])
    );
    expect(useAppStore.getState().primaryColor).toBe('#1677ff');
    expect(useAppStore.getState().layout).toBe('mix');
    expect(useAppStore.getState().size).toBe('middle');
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    useAppStore.getState().toggleDark();
    expect(useAppStore.getState().dark).toBe(true);
    expect(localStorage.getItem('app.dark')).toBe('true');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    useAppStore.getState().setPrimaryColor('#059669');
    expect(localStorage.getItem('app.primaryColor')).toBe('#059669');
    expect(document.documentElement.style.getPropertyValue('--ant-color-primary')).toBe('#059669');

    useAppStore.getState().toggleDark();
    expect(useAppStore.getState().dark).toBe(false);
    expect(localStorage.getItem('app.dark')).toBe('false');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('usePermissionStore deduplicates concurrent fetchPermissionInfo calls and checks wildcards', async () => {
    vi.resetModules();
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
        menus: Array<{ id: number; name: string; type: number; path: string }>;
      };
    }>();
    apiMocks.getAdminApiSystemAuthGetPermissionInfo.mockReturnValue(deferred.promise);

    const { usePermissionStore } = await import('@/store/permission');
    const { useAuthStore } = await import('@/store/auth');

    const p1 = usePermissionStore.getState().fetchPermissionInfo();
    const p2 = usePermissionStore.getState().fetchPermissionInfo();
    expect(apiMocks.getAdminApiSystemAuthGetPermissionInfo).toHaveBeenCalledTimes(1);

    deferred.resolve({
      data: {
        user: {
          id: 1,
          username: 'tester',
          nickname: '测试员',
          avatar: '',
          deptId: 10,
          tenantId: 1,
          isPlatformAdmin: false,
        },
        roles: ['editor'],
        permissions: ['system:user:query', 'system:role:list'],
        menus: [{ id: 1, name: '系统管理', type: 1, path: '/system' }],
      },
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(r2);
    expect(useAuthStore.getState().getDisplayName()).toBe('测试员');
    expect(usePermissionStore.getState().loaded).toBe(true);

    expect(usePermissionStore.getState().hasPermission('system:user:query')).toBe(true);
    expect(usePermissionStore.getState().hasPermission(['missing', 'system:role:list'])).toBe(true);
    expect(usePermissionStore.getState().hasPermission('system:user:delete')).toBe(false);
    expect(usePermissionStore.getState().hasPermission(['a', 'b'])).toBe(false);
    expect(usePermissionStore.getState().hasPermission([])).toBe(true);
    expect(usePermissionStore.getState().hasRole('editor')).toBe(true);
    expect(usePermissionStore.getState().hasRole('admin')).toBe(false);

    usePermissionStore.setState({ permissions: ['*:*:*'], roles: ['guest'] });
    expect(usePermissionStore.getState().hasPermission('any:perm:here')).toBe(true);

    usePermissionStore.setState({ permissions: [], roles: ['super_admin'] });
    expect(usePermissionStore.getState().hasPermission('any:perm:here')).toBe(true);
    expect(usePermissionStore.getState().hasRole('other_role')).toBe(true);

    // Late in-flight resolution after reset must not repopulate permission state
    const staleDeferred = createDeferred<{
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
        menus: Array<{ id: number; name: string; type: number; path: string }>;
      };
    }>();
    apiMocks.getAdminApiSystemAuthGetPermissionInfo.mockReturnValueOnce(staleDeferred.promise);
    const staleCall = usePermissionStore.getState().fetchPermissionInfo();
    usePermissionStore.getState().reset();
    staleDeferred.resolve({
      data: {
        user: {
          id: 2,
          username: 'stale',
          nickname: '过期',
          avatar: '',
          deptId: 1,
          tenantId: 1,
          isPlatformAdmin: false,
        },
        roles: ['stale_role'],
        permissions: ['stale:perm'],
        menus: [],
      },
    });
    await staleCall;
    expect(usePermissionStore.getState().loaded).toBe(false);
    expect(usePermissionStore.getState().roles).toEqual([]);
  });

  it('useTagsViewStore pins /dashboard, refuses closing affix, returns fallback tab, and tracks refreshVersions', async () => {
    vi.resetModules();
    const { HOME_TAB, useTagsViewStore } = await import('@/store/tagsView');

    expect(HOME_TAB).toMatchObject({ path: '/dashboard', affix: true });
    expect(useTagsViewStore.getState().visitedViews).toEqual([HOME_TAB]);
    expect(useTagsViewStore.getState().delView('/dashboard')).toBeUndefined();
    expect(useTagsViewStore.getState().visitedViews).toHaveLength(1);

    useTagsViewStore.getState().addView({
      path: '/system/user',
      fullPath: '/system/user?page=1',
      name: 'SystemUser',
      title: '用户管理',
    });
    useTagsViewStore.getState().addView({
      path: '/system/role',
      fullPath: '/system/role',
      name: 'SystemRole',
      title: '角色管理',
    });

    expect(useTagsViewStore.getState().getRefreshVersion('/system/user?page=1')).toBe(0);
    useTagsViewStore.getState().triggerRefresh('/system/user?page=1');
    useTagsViewStore.getState().triggerRefresh('/system/user?page=1');
    expect(useTagsViewStore.getState().getRefreshVersion('/system/user?page=1')).toBe(2);

    const fallback = useTagsViewStore.getState().delView('/system/user');
    expect(fallback?.path).toBe('/dashboard');
    expect(useTagsViewStore.getState().visitedViews.map((t) => t.path)).toEqual([
      '/dashboard',
      '/system/role',
    ]);
    expect(useTagsViewStore.getState().getRefreshVersion('/system/user?page=1')).toBe(0);

    useTagsViewStore.getState().addView({
      path: '/system/menu',
      fullPath: '/system/menu',
      name: 'SystemMenu',
      title: '菜单管理',
    });
    useTagsViewStore.getState().delOthers('/system/menu');
    expect(useTagsViewStore.getState().visitedViews.map((t) => t.path)).toEqual([
      '/dashboard',
      '/system/menu',
    ]);

    useTagsViewStore.getState().delAll();
    expect(useTagsViewStore.getState().visitedViews).toEqual([HOME_TAB]);
    expect(useTagsViewStore.getState().refreshVersions).toEqual({});
  });

  it('useNotifyStore uses ?ticket=, caps at 30, ignores late ticket after disconnect, and backs off 2s->4s->30s', async () => {
    vi.useFakeTimers();
    vi.resetModules();

    const feedback = createMockFeedback();
    const { registerFeedback } = await import('@/utils/feedback');
    registerFeedback(feedback as never);

    const { useNotifyStore } = await import('@/store/notify');
    localStorage.setItem('accessToken', 'tok-1');

    // 1. Ticket encoding + 30-item cap + notification bridge
    const rawTicket = 't+1/2=3';
    apiMocks.postAdminApiSystemNotifySseTicket.mockResolvedValue({ data: { ticket: rawTicket } });

    await useNotifyStore.getState().connectSse();
    expect(apiMocks.postAdminApiSystemNotifySseTicket).toHaveBeenCalledTimes(1);
    expect(MockEventSource.instances).toHaveLength(1);
    const es1 = MockEventSource.instances[0];
    expect(es1.url).toContain(`/system/notify/sse?ticket=${encodeURIComponent(rawTicket)}`);
    expect(es1.url).not.toContain('token=');

    es1.emit('connected');
    expect(useNotifyStore.getState().connected).toBe(true);

    for (let i = 1; i <= 35; i += 1) {
      es1.emit('notify', {
        id: i,
        userId: 1,
        title: `通知 ${i}`,
        content: `内容 ${i}`,
        readStatus: false,
        readTime: '',
        createTime: '2026-12-31T00:00:00.000Z',
      });
    }
    expect(useNotifyStore.getState().messages).toHaveLength(30);
    expect(useNotifyStore.getState().messages[0].id).toBe(35);
    expect(useNotifyStore.getState().messages[29].id).toBe(6);
    expect(useNotifyStore.getState().unreadCount).toBe(35);
    expect(feedback.notification.info).toHaveBeenCalledTimes(35);
    expect(feedback.notification.info).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: '通知 35', description: '内容 35' })
    );

    // 2. Exponential backoff on onerror: 2000ms -> 4000ms -> ... capped at 30000ms
    es1.triggerError();
    expect(es1.closed).toBe(true);
    expect(useNotifyStore.getState().connected).toBe(false);

    await vi.advanceTimersByTimeAsync(1999);
    expect(apiMocks.postAdminApiSystemNotifySseTicket).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(apiMocks.postAdminApiSystemNotifySseTicket).toHaveBeenCalledTimes(2);
    expect(MockEventSource.instances).toHaveLength(2);

    const es2 = MockEventSource.instances[1];
    es2.triggerError();
    await vi.advanceTimersByTimeAsync(3999);
    expect(apiMocks.postAdminApiSystemNotifySseTicket).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(apiMocks.postAdminApiSystemNotifySseTicket).toHaveBeenCalledTimes(3);

    // Trigger enough failures to hit 30_000ms cap (next delays: 8s, 16s, 30s)
    MockEventSource.instances[2].triggerError();
    await vi.advanceTimersByTimeAsync(8000);
    expect(apiMocks.postAdminApiSystemNotifySseTicket).toHaveBeenCalledTimes(4);

    MockEventSource.instances[3].triggerError();
    await vi.advanceTimersByTimeAsync(16000);
    expect(apiMocks.postAdminApiSystemNotifySseTicket).toHaveBeenCalledTimes(5);

    MockEventSource.instances[4].triggerError();
    await vi.advanceTimersByTimeAsync(29999);
    expect(apiMocks.postAdminApiSystemNotifySseTicket).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(1);
    expect(apiMocks.postAdminApiSystemNotifySseTicket).toHaveBeenCalledTimes(6);

    // 3. Late ticket resolution after disconnectSse() is ignored
    useNotifyStore.getState().disconnectSse();
    const countBeforeLate = MockEventSource.instances.length;
    const lateTicket = createDeferred<{ data: { ticket: string } }>();
    apiMocks.postAdminApiSystemNotifySseTicket.mockReturnValueOnce(lateTicket.promise);

    const pendingConnect = useNotifyStore.getState().connectSse();
    useNotifyStore.getState().disconnectSse();
    lateTicket.resolve({ data: { ticket: 'late-ticket' } });
    await pendingConnect;
    expect(MockEventSource.instances).toHaveLength(countBeforeLate);
  });

  it('request.ts deduplicates parallel 401 refresh calls, preserves AxiosHeaders, and guards post-logout stale race', async () => {
    vi.resetModules();
    const feedback = createMockFeedback();
    const { registerFeedback, resetToastDedup } = await import('@/utils/feedback');
    registerFeedback(feedback as never);
    resetToastDedup();

    const navigateSpy = vi.fn();
    const { registerNavigator } = await import('@/router/navigation');
    registerNavigator(navigateSpy);

    const { orvalMutator, showErrorToast } = await import('@/utils/request');

    // Toast dedup sanity check (1500ms)
    vi.useFakeTimers();
    showErrorToast('重复错误');
    showErrorToast('重复错误');
    expect(feedback.message.error).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1500);
    showErrorToast('重复错误');
    expect(feedback.message.error).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    feedback.message.error.mockClear();
    resetToastDedup();

    // Case A: Two parallel 401 requests trigger a single refresh and both replay with new token + merged AxiosHeaders
    localStorage.setItem('accessToken', 'expired-tok');
    localStorage.setItem('refreshToken', 'refresh-tok-1');
    localStorage.setItem('tenantId', '7');

    const refreshDeferred = createDeferred<{
      data: {
        code: number;
        data: { accessToken: string; refreshToken: string; expiresTime: number };
        msg: string;
      };
    }>();
    const refreshSpy = vi.spyOn(axios, 'post').mockReturnValueOnce(refreshDeferred.promise as never);

    const seenHeaders: Array<{ url: string; auth: string; custom: string }> = [];
    const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
      const auth = String(config.headers.get('Authorization') ?? '');
      const custom = String(config.headers.get('X-Custom') ?? '');
      seenHeaders.push({ url: String(config.url), auth, custom });
      if (auth === 'Bearer expired-tok') {
        throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, undefined, {
          status: 401,
          statusText: 'Unauthorized',
          headers: {},
          config,
          data: { code: 401, data: null, msg: 'expired' },
        });
      }
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { code: 0, data: { url: config.url, auth, custom }, msg: '' },
      };
    };

    const req1 = orvalMutator<{ code: number; data: { url: string; auth: string; custom: string } }>(
      { url: '/admin-api/system/user/page', method: 'GET', headers: new AxiosHeaders({ 'X-Custom': 'h1' }) },
      { adapter }
    );
    const req2 = orvalMutator<{ code: number; data: { url: string; auth: string; custom: string } }>(
      { url: '/admin-api/system/role/page', method: 'GET', headers: new AxiosHeaders({ 'X-Custom': 'h2' }) },
      { adapter }
    );

    await vi.waitFor(() => expect(refreshSpy).toHaveBeenCalledTimes(1));
    refreshDeferred.resolve({
      data: {
        code: 0,
        data: { accessToken: 'new-tok-2', refreshToken: 'refresh-tok-2', expiresTime: 999999 },
        msg: '',
      },
    });

    const [res1, res2] = await Promise.all([req1, req2]);
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(res1.data).toEqual({ url: '/system/user/page', auth: 'Bearer new-tok-2', custom: 'h1' });
    expect(res2.data).toEqual({ url: '/system/role/page', auth: 'Bearer new-tok-2', custom: 'h2' });
    expect(localStorage.getItem('accessToken')).toBe('new-tok-2');
    expect(localStorage.getItem('refreshToken')).toBe('refresh-tok-2');
    expect(navigateSpy).not.toHaveBeenCalled();

    // Case B: Post-logout race — refreshToken cleared mid-refresh returns stale without restoring tokens or toasting
    localStorage.setItem('accessToken', 'tok-before-logout');
    localStorage.setItem('refreshToken', 'rt-before-logout');
    const staleRefreshDeferred = createDeferred<{
      data: {
        code: number;
        data: { accessToken: string; refreshToken: string; expiresTime: number };
        msg: string;
      };
    }>();
    refreshSpy.mockReturnValueOnce(staleRefreshDeferred.promise as never);

    const staleReq = orvalMutator(
      { url: '/admin-api/system/user/page', method: 'GET' },
      {
        adapter: async (config: InternalAxiosRequestConfig) => {
          throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, undefined, {
            status: 401,
            statusText: 'Unauthorized',
            headers: {},
            config,
            data: { code: 401, data: null, msg: 'expired' },
          });
        },
      }
    );

    await vi.waitFor(() => expect(refreshSpy).toHaveBeenCalledTimes(2));
    // Simulate user logging out mid-refresh
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    staleRefreshDeferred.resolve({
      data: {
        code: 0,
        data: { accessToken: 'zombie-tok', refreshToken: 'zombie-rt', expiresTime: 123456 },
        msg: '',
      },
    });

    await expect(staleReq).rejects.toThrow();
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expect(feedback.message.error).not.toHaveBeenCalled();
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('request.ts aborts stale refresh if logout runs in the microtask during auth store import', async () => {
    vi.resetModules();
    const feedback = createMockFeedback();
    const { registerFeedback, resetToastDedup } = await import('@/utils/feedback');
    registerFeedback(feedback as never);
    resetToastDedup();

    const navigateSpy = vi.fn();
    const { registerNavigator } = await import('@/router/navigation');
    registerNavigator(navigateSpy);

    const { useAuthStore } = await import('@/store/auth');
    const { orvalMutator } = await import('@/utils/request');

    useAuthStore.getState().setTokens({
      accessToken: 'tok-before-race',
      refreshToken: 'rt-before-race',
      expiresTime: 1000,
    });

    const raceDeferred = createDeferred<{
      data: {
        code: number;
        data: { accessToken: string; refreshToken: string; expiresTime: number };
        msg: string;
      };
    }>();
    const refreshSpy = vi.spyOn(axios, 'post').mockReturnValueOnce(raceDeferred.promise as never);

    const req = orvalMutator(
      { url: '/admin-api/system/user/page', method: 'GET' },
      {
        adapter: async (config: InternalAxiosRequestConfig) => {
          throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, undefined, {
            status: 401,
            statusText: 'Unauthorized',
            headers: {},
            config,
            data: { code: 401, data: null, msg: 'expired' },
          });
        },
      }
    );

    await vi.waitFor(() => expect(refreshSpy).toHaveBeenCalledTimes(1));

    // Resolve refresh first, then clear session on the next microtask while await import('@/store/auth') is pending
    raceDeferred.resolve({
      data: {
        code: 0,
        data: { accessToken: 'zombie-tok', refreshToken: 'zombie-rt', expiresTime: 999999 },
        msg: '',
      },
    });
    await Promise.resolve();
    useAuthStore.getState().clearLocalState();

    await expect(req).rejects.toThrow();
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expect(useAuthStore.getState().accessToken).toBe('');
    expect(useAuthStore.getState().refreshToken).toBe('');
    expect(feedback.message.error).not.toHaveBeenCalled();
    expect(navigateSpy).not.toHaveBeenCalled();

    // Verify logout calls postAdminApiSystemAuthLogout through unwrapApi and clears local state even on null data
    useAuthStore.getState().setTokens({
      accessToken: 'tok-logout',
      refreshToken: 'rt-logout',
      expiresTime: 2000,
    });
    apiMocks.postAdminApiSystemAuthLogout.mockResolvedValueOnce({ data: null });
    await useAuthStore.getState().logout();
    expect(apiMocks.postAdminApiSystemAuthLogout).toHaveBeenCalledWith({ refreshToken: 'rt-logout' });
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(useAuthStore.getState().accessToken).toBe('');
  });

  it('useDictStore deduplicates inflight loadDict calls and invalidates cleanly', async () => {
    vi.resetModules();
    const deferred = createDeferred<{
      data: Array<{
        id: number;
        dictType: string;
        label: string;
        value: string;
        colorType: string;
        cssClass: string;
        sort: number;
        status: number;
      }>;
    }>();
    apiMocks.getAdminApiSystemDictDataListByType.mockReturnValue(deferred.promise);

    const { useDictStore } = await import('@/store/dict');
    const p1 = useDictStore.getState().loadDict('sys_status');
    const p2 = useDictStore.getState().loadDict('sys_status');
    expect(apiMocks.getAdminApiSystemDictDataListByType).toHaveBeenCalledTimes(1);

    deferred.resolve({
      data: [
        {
          id: 1,
          dictType: 'sys_status',
          label: '开启',
          value: '0',
          colorType: 'success',
          cssClass: '',
          sort: 1,
          status: 0,
        },
      ],
    });
    const [d1, d2] = await Promise.all([p1, p2]);
    expect(d1).toEqual(d2);
    expect(useDictStore.getState().dictMap.sys_status).toHaveLength(1);

    useDictStore.getState().invalidate('sys_status');
    expect(useDictStore.getState().dictMap.sys_status).toBeUndefined();
    expect(useDictStore.getState().version).toBe(1);
  });

  it('format helpers handle empty, byte thresholds, and uptime', async () => {
    const { formatDateTime, formatFileSize, formatUptime } = await import('@/utils/format');
    expect(formatDateTime(null)).toBe('-');
    expect(formatDateTime('')).toBe('-');
    expect(formatDateTime('2026-12-31T08:09:10.000Z')).toMatch(/^2026-12-31 \d{2}:\d{2}:\d{2}$/);
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1024)).toBe('1.00 KB');
    expect(formatUptime(3661)).toBe('1h 1m 1s');
  });
});
