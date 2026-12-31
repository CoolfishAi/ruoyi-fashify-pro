import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'Login',
    component: () => import('@/views/login/index.vue'),
    meta: { title: '登录' },
  },
  {
    path: '/',
    component: () => import('@/layout/index.vue'),
    redirect: '/dashboard',
    children: [
      { path: 'dashboard', name: 'Dashboard', component: () => import('@/views/dashboard/index.vue'), meta: { title: '首页大盘' } },
      { path: 'system/user', name: 'SystemUser', component: () => import('@/views/system/user/index.vue'), meta: { title: '用户管理' } },
      { path: 'system/role', name: 'SystemRole', component: () => import('@/views/system/role/index.vue'), meta: { title: '角色管理' } },
      { path: 'system/menu', name: 'SystemMenu', component: () => import('@/views/system/menu/index.vue'), meta: { title: '菜单管理' } },
      { path: 'system/dept', name: 'SystemDept', component: () => import('@/views/system/dept/index.vue'), meta: { title: '部门管理' } },
      { path: 'system/dict', name: 'SystemDict', component: () => import('@/views/system/dict/index.vue'), meta: { title: '字典管理' } },
      { path: 'system/tenant', name: 'SystemTenant', component: () => import('@/views/system/tenant/index.vue'), meta: { title: '租户管理' } },
      { path: 'infra/config', name: 'InfraConfig', component: () => import('@/views/infra/config/index.vue'), meta: { title: '参数配置' } },
      { path: 'infra/log', name: 'InfraLog', component: () => import('@/views/infra/log/index.vue'), meta: { title: '操作日志' } },
      { path: 'infra/monitor', name: 'InfraMonitor', component: () => import('@/views/infra/monitor/index.vue'), meta: { title: '系统监控' } },
    ],
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'NotFound',
    component: () => import('@/views/error/404.vue'),
    meta: { title: '页面不存在' },
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

export default router;
