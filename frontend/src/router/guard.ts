import router from './index';

const WHITE_LIST = ['/login'];

router.beforeEach((to) => {
  const token = localStorage.getItem('accessToken');
  if (token) {
    if (to.path === '/login') return '/';
    return true;
  }
  if (WHITE_LIST.includes(to.path)) return true;
  return { path: '/login', query: { redirect: to.fullPath } };
});
