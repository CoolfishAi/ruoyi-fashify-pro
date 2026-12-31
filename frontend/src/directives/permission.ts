import type { App, Directive } from 'vue';
import { usePermissionStore } from '@/store/modules/permission';

const hasPermiDirective: Directive<HTMLElement, string | string[]> = {
  mounted(el, binding) {
    const store = usePermissionStore();
    if (!store.hasPermission(binding.value)) {
      el.parentNode?.removeChild(el);
    }
  },
};

const hasRoleDirective: Directive<HTMLElement, string | string[]> = {
  mounted(el, binding) {
    const store = usePermissionStore();
    if (!store.hasRole(binding.value)) {
      el.parentNode?.removeChild(el);
    }
  },
};

export function registerPermissionDirectives(app: App) {
  app.directive('hasPermi', hasPermiDirective);
  app.directive('hasRole', hasRoleDirective);
}
