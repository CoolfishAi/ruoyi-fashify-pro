import router, { registerDynamicRoutes, resetDynamicRoutes } from './index';
import { useAuthStore } from '@/store/modules/auth';
import { useNotifyStore } from '@/store/modules/notify';
import { usePermissionStore } from '@/store/modules/permission';
import { useTagsViewStore } from '@/store/modules/tagsView';

const WHITE_LIST = ['/login', '/403', '/500'];

function setProgress(percent: number) {
  let bar = document.getElementById('route-progress-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'route-progress-bar';
    document.body.appendChild(bar);
  }
  if (percent >= 100) {
    bar.style.width = '100%';
    bar.style.opacity = '0';
    setTimeout(() => {
      if (bar) {
        bar.style.width = '0%';
      }
    }, 260);
  } else {
    bar.style.opacity = '1';
    bar.style.width = `${percent}%`;
  }
}

router.beforeEach(async (to) => {
  setProgress(35);
  const authStore = useAuthStore();
  const permissionStore = usePermissionStore();
  const token = authStore.accessToken || localStorage.getItem('accessToken') || '';

  if (token) {
    if (to.path === '/login') {
      return '/';
    }

    if (!permissionStore.loaded) {
      try {
        const info = await permissionStore.fetchPermissionInfo();
        registerDynamicRoutes(info.menus);
        return { path: to.path, query: to.query, hash: to.hash, replace: true };
      } catch {
        authStore.clearLocalState();
        permissionStore.reset();
        useTagsViewStore().reset();
        useNotifyStore().reset();
        resetDynamicRoutes();
        return { path: '/login', query: { redirect: to.fullPath } };
      }
    }

    const requiredPerm = to.meta?.permission as string | undefined;
    if (requiredPerm && !permissionStore.hasPermission(requiredPerm)) {
      return '/403';
    }
    return true;
  }

  if (WHITE_LIST.includes(to.path)) {
    return true;
  }
  return { path: '/login', query: { redirect: to.fullPath } };
});

router.afterEach((to) => {
  const title = to.meta?.title ? `${String(to.meta.title)} - RuoYi-Fastify-Pro` : 'RuoYi-Fastify-Pro';
  document.title = title;
  const tagsViewStore = useTagsViewStore();
  tagsViewStore.addView(to);
  setProgress(100);
});
