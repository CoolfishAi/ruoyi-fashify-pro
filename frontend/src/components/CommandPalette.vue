<template>
  <el-dialog
    v-model="appStore.commandOpen"
    width="520px"
    :show-close="false"
    align-center
    class="command-palette-dialog"
  >
    <div class="space-y-3">
      <el-input
        ref="inputRef"
        v-model="keyword"
        placeholder="输入菜单名称或路径快速跳转 (Esc 关闭)"
        clearable
        autofocus
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>

      <div class="max-h-72 overflow-y-auto divide-y dark:divide-slate-800">
        <button
          v-for="item in matches"
          :key="item.path"
          type="button"
          class="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors"
          @click="navigate(item.path)"
        >
          <div class="flex items-center gap-2">
            <el-icon v-if="item.icon"><component :is="item.icon" /></el-icon>
            <span class="text-sm font-medium">{{ item.name }}</span>
          </div>
          <span class="text-xs text-slate-400">{{ item.path }}</span>
        </button>
        <div v-if="matches.length === 0" class="py-8 text-center text-sm text-slate-400">
          未找到匹配菜单
        </div>
      </div>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAppStore } from '@/store/modules/app';
import { usePermissionStore, type MenuNode } from '@/store/modules/permission';

const appStore = useAppStore();
const permissionStore = usePermissionStore();
const router = useRouter();
const keyword = ref('');

function flattenMenus(nodes: MenuNode[]): Array<{ name: string; path: string; icon: string }> {
  const list: Array<{ name: string; path: string; icon: string }> = [
    { name: '首页大盘', path: '/dashboard', icon: 'Odometer' },
    { name: '个人中心', path: '/user/profile', icon: 'User' },
  ];
  const walk = (arr: MenuNode[]) => {
    for (const n of arr) {
      if (n.type === 2 && n.path) {
        list.push({ name: n.name, path: n.path, icon: n.icon || '' });
      }
      if (n.children?.length) walk(n.children);
    }
  };
  walk(nodes);
  return list;
}

const matches = computed(() => {
  const all = flattenMenus(permissionStore.menus);
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return all;
  return all.filter((m) => m.name.toLowerCase().includes(kw) || m.path.toLowerCase().includes(kw));
});

function navigate(path: string) {
  appStore.commandOpen = false;
  keyword.value = '';
  void router.push(path);
}

function onKeydown(evt: KeyboardEvent) {
  if ((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === 'k') {
    evt.preventDefault();
    appStore.commandOpen = !appStore.commandOpen;
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>
