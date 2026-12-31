import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import type { MenuNode } from '@/store/modules/permission';

const viewModules = import.meta.glob('../views/**/*.vue');
const dynamicRouteNames = new Set<string>();

const baseRoutes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'Login',
    component: () => import('@/views/login/index.vue'),
    meta: { title: '登录', hideTab: true },
  },
  {
    path: '/403',
    name: 'Forbidden',
    component: () => import('@/views/error/403.vue'),
    meta: { title: '无权限', hideTab: true },
  },
  {
    path: '/500',
    name: 'ServerError',
    component: () => import('@/views/error/500.vue'),
    meta: { title: '服务异常', hideTab: true },
  },
  {
    path: '/',
    name: 'Layout',
    component: () => import('@/layout/index.vue'),
    redirect: '/dashboard',
    children: [
      {
        path: 'dashboard',
        name: 'Dashboard',
        component: () => import('@/views/dashboard/index.vue'),
        meta: { title: '首页大盘', keepAlive: true },
      },
      {
        path: 'user/profile',
        name: 'UserProfile',
        component: () => import('@/views/system/profile/index.vue'),
        meta: { title: '个人中心', keepAlive: false },
      },
    ],
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes: baseRoutes,
});

function toRouteName(path: string, id: number): string {
  const cleaned = path
    .replace(/^\/+/, '')
    .split(/[/:-]+/)
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join('');
  return cleaned || `Menu_${id}`;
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

export function registerDynamicRoutes(menus: MenuNode[]) {
  resetDynamicRoutes();
  const leaves = collectLeafMenus(menus);

  for (const menu of leaves) {
    const cleanComponent = menu.component!.replace(/^\/+/, '').replace(/\.vue$/, '');
    const loader = viewModules[`../views/${cleanComponent}.vue`];
    if (!loader) continue;
    const routeName = toRouteName(menu.path, menu.id);
    const relativePath = menu.path.replace(/^\/+/, '');
    router.addRoute('Layout', {
      path: relativePath,
      name: routeName,
      component: loader,
      meta: {
        title: menu.name,
        icon: menu.icon || '',
        permission: menu.permission || '',
        keepAlive: menu.keepAlive !== false,
      },
    });
    dynamicRouteNames.add(routeName);
  }

  // Register fallback 404 after dynamic routes so deep links resolve first
  router.addRoute({
    path: '/:pathMatch(.*)*',
    name: 'NotFound',
    component: () => import('@/views/error/404.vue'),
    meta: { title: '页面不存在', hideTab: true },
  });
  dynamicRouteNames.add('NotFound');
}

export function resetDynamicRoutes() {
  for (const name of dynamicRouteNames) {
    if (router.hasRoute(name)) {
      router.removeRoute(name);
    }
  }
  dynamicRouteNames.clear();
}

export default router;
