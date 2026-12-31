import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  type ComponentType,
  type FC,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';
import { Spin } from 'antd';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { MainLayout } from '@/layout';
import { resolveSafeRedirect } from '@/router/navigation';
import { useAuthStore } from '@/store/auth';
import { useNotifyStore } from '@/store/notify';
import { usePermissionStore, type MenuNode } from '@/store/permission';
import { useTagsViewStore } from '@/store/tagsView';
import { DashboardPage } from '@/views/dashboard';
import { Forbidden403 } from '@/views/error/403';
import { NotFound404 } from '@/views/error/404';
import { ServerError500 } from '@/views/error/500';
import { LoginPage } from '@/views/login';
import { ProfilePage } from '@/views/system/profile';

const viewModules = import.meta.glob<{ default: ComponentType }>('../views/**/*.tsx');
const lazyViewCache = new Map<string, LazyExoticComponent<ComponentType>>();

function getLazyView(componentKey: string): LazyExoticComponent<ComponentType> | null {
  const cleanKey = componentKey.replace(/^\/+/, '').replace(/\.(vue|tsx)$/, '');
  const cached = lazyViewCache.get(cleanKey);
  if (cached) return cached;
  const loader = viewModules[`../views/${cleanKey}.tsx`];
  if (!loader) return null;
  const LazyComp = lazy(loader);
  lazyViewCache.set(cleanKey, LazyComp);
  return LazyComp;
}

function collectLeafMenus(nodes: MenuNode[]): MenuNode[] {
  const result: MenuNode[] = [];
  for (const node of nodes) {
    if (node.type === 2 && node.path && node.component) {
      result.push(node);
    }
    if (node.children?.length) {
      result.push(...collectLeafMenus(node.children));
    }
  }
  return result;
}

function findMenuByPath(nodes: MenuNode[], pathname: string): MenuNode | null {
  for (const node of nodes) {
    if (node.type === 2 && node.path === pathname) {
      return node;
    }
    if (node.children?.length) {
      const found = findMenuByPath(node.children, pathname);
      if (found) return found;
    }
  }
  return null;
}

function setProgress(percent: number): void {
  if (typeof document === 'undefined') return;
  let bar = document.getElementById('route-progress-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'route-progress-bar';
    document.body.appendChild(bar);
  }
  if (percent >= 100) {
    bar.style.width = '100%';
    bar.style.opacity = '0';
    window.setTimeout(() => {
      if (bar) bar.style.width = '0%';
    }, 260);
  } else {
    bar.style.opacity = '1';
    bar.style.width = `${percent}%`;
  }
}

const FullScreenSpin: FC = () => (
  <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 dark:bg-slate-950">
    <Spin size="large" />
  </div>
);

const PageLoadingFallback: FC = () => (
  <div className="min-h-[320px] w-full flex items-center justify-center">
    <Spin size="large" />
  </div>
);

const GuestOnly: FC<{ children: ReactNode }> = ({ children }) => {
  const location = useLocation();
  const accessToken = useAuthStore((state) => state.accessToken);
  const authenticating = useAuthStore((state) => state.authenticating);
  const token =
    accessToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') || '' : '');
  if (Boolean(token) && !authenticating) {
    return <Navigate to={resolveSafeRedirect(location.search)} replace />;
  }
  return <>{children}</>;
};

const RequireAuth: FC<{ children: ReactNode }> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const accessToken = useAuthStore((state) => state.accessToken);
  const loaded = usePermissionStore((state) => state.loaded);
  const fetchPermissionInfo = usePermissionStore((state) => state.fetchPermissionInfo);

  const token =
    accessToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') || '' : '');
  const fullPath = `${location.pathname}${location.search}${location.hash}`;

  useEffect(() => {
    if (!token || loaded) return;
    let active = true;
    void fetchPermissionInfo().catch(() => {
      if (!active) return;
      useAuthStore.getState().clearLocalState();
      usePermissionStore.getState().reset();
      useTagsViewStore.getState().reset();
      useNotifyStore.getState().reset();
      navigate(`/login?redirect=${encodeURIComponent(fullPath)}`, { replace: true });
    });
    return () => {
      active = false;
    };
  }, [token, loaded, fetchPermissionInfo, navigate, fullPath]);

  if (!token) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(fullPath)}`} replace />;
  }

  if (!loaded) {
    return <FullScreenSpin />;
  }

  return <>{children}</>;
};

const RequirePermission: FC<{ permission?: string; children: ReactNode }> = ({
  permission,
  children,
}) => {
  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);

  if (permission && !hasPermission(permission)) {
    return <Navigate to="/403" replace />;
  }

  return <>{children}</>;
};

const RouteProgressSync: FC = () => {
  const location = useLocation();
  const menus = usePermissionStore((state) => state.menus);
  const loaded = usePermissionStore((state) => state.loaded);
  const addView = useTagsViewStore((state) => state.addView);

  useEffect(() => {
    setProgress(35);
    const { pathname, search } = location;
    const fullPath = `${pathname}${search}`;

    let title = '';
    let shouldAddTab = false;
    let keepAlive = true;

    if (pathname === '/login') {
      title = '登录';
    } else if (pathname === '/403') {
      title = '无权限';
    } else if (pathname === '/404') {
      title = '页面不存在';
    } else if (pathname === '/500') {
      title = '服务异常';
    } else if (pathname === '/dashboard' || pathname === '/') {
      title = '首页大盘';
      shouldAddTab = pathname === '/dashboard';
    } else if (pathname === '/user/profile') {
      title = '个人中心';
      shouldAddTab = true;
      keepAlive = false;
    } else {
      const matched = findMenuByPath(menus, pathname);
      if (matched) {
        title = matched.name;
        shouldAddTab = true;
        keepAlive = matched.keepAlive !== false;
      } else if (loaded) {
        title = '页面不存在';
      }
    }

    document.title = title ? `${title} - RuoYi-Fastify-Pro` : 'RuoYi-Fastify-Pro';

    if (shouldAddTab) {
      addView({
        path: pathname,
        fullPath,
        name: pathname,
        title,
        affix: pathname === '/dashboard',
        keepAlive,
      });
    }

    const doneTimer = window.setTimeout(() => setProgress(100), 120);
    return () => window.clearTimeout(doneTimer);
  }, [location, menus, loaded, addView]);

  return null;
};

export const AppRoutes: FC = () => {
  const menus = usePermissionStore((state) => state.menus);
  const loaded = usePermissionStore((state) => state.loaded);

  const dynamicRoutes = useMemo(() => {
    const leaves = collectLeafMenus(menus);
    return leaves.map((menu) => {
      const relativePath = menu.path.replace(/^\/+/, '');
      const LazyView = menu.component ? getLazyView(menu.component) : null;
      const content = LazyView ? (
        <Suspense fallback={<PageLoadingFallback />}>
          <LazyView />
        </Suspense>
      ) : (
        <NotFound404 />
      );
      return (
        <Route
          key={menu.id}
          path={relativePath}
          element={<RequirePermission permission={menu.permission}>{content}</RequirePermission>}
        />
      );
    });
  }, [menus]);

  return (
    <>
      <RouteProgressSync />
      <Routes>
        <Route
          path="/login"
          element={
            <GuestOnly>
              <LoginPage />
            </GuestOnly>
          }
        />
        <Route path="/403" element={<Forbidden403 />} />
        <Route path="/500" element={<ServerError500 />} />
        <Route
          path="/"
          element={
            <RequireAuth>
              <MainLayout />
            </RequireAuth>
          }
        >
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="user/profile" element={<ProfilePage />} />
          {dynamicRoutes}
        </Route>
        <Route
          path="*"
          element={
            loaded ? (
              <NotFound404 />
            ) : (
              <RequireAuth>
                <FullScreenSpin />
              </RequireAuth>
            )
          }
        />
      </Routes>
    </>
  );
};

export default AppRoutes;
