<template>
  <el-container class="h-screen w-screen overflow-hidden bg-slate-50 dark:bg-slate-950">
    <!-- Desktop Sidebar -->
    <el-aside
      v-if="!appStore.isMobile"
      :width="appStore.collapsed ? '64px' : '220px'"
      class="bg-slate-900 text-white flex flex-col transition-all duration-200 border-r border-slate-800 shrink-0"
    >
      <div
        class="h-14 flex items-center justify-center gap-2 font-bold text-base border-b border-slate-800 cursor-pointer px-3"
        @click="router.push('/dashboard')"
      >
        <el-icon :size="20" class="text-sky-400"><Platform /></el-icon>
        <span v-if="!appStore.collapsed" class="truncate">RuoYi-Fastify</span>
      </div>
      <el-menu
        :default-active="route.path"
        :collapse="appStore.collapsed"
        :collapse-transition="false"
        router
        background-color="#0f172a"
        text-color="#cbd5e1"
        active-text-color="#38bdf8"
        class="border-r-0 flex-1 overflow-y-auto"
      >
        <SidebarItem v-for="item in sidebarMenus" :key="item.id" :item="item" />
      </el-menu>
    </el-aside>

    <!-- Mobile Drawer Sidebar -->
    <el-drawer
      v-else
      v-model="appStore.mobileDrawerOpen"
      direction="ltr"
      :with-header="false"
      size="230px"
      body-class="!p-0 bg-slate-900"
    >
      <div class="h-14 flex items-center justify-center font-bold text-white border-b border-slate-800">
        RuoYi-Fastify
      </div>
      <el-menu
        :default-active="route.path"
        router
        background-color="#0f172a"
        text-color="#cbd5e1"
        active-text-color="#38bdf8"
        class="border-r-0"
        @select="appStore.mobileDrawerOpen = false"
      >
        <SidebarItem v-for="item in sidebarMenus" :key="item.id" :item="item" />
      </el-menu>
    </el-drawer>

    <el-container class="min-w-0 flex-col">
      <el-header class="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-4 shrink-0">
        <div class="flex items-center gap-3 min-w-0">
          <el-button circle text :aria-label="t('layout.toggleSidebar')" @click="appStore.toggleSidebar">
            <el-icon :size="18">
              <Expand v-if="appStore.collapsed" />
              <Fold v-else />
            </el-icon>
          </el-button>

          <el-breadcrumb separator="/" class="hidden sm:flex">
            <el-breadcrumb-item :to="{ path: '/dashboard' }">{{ t('layout.home') }}</el-breadcrumb-item>
            <el-breadcrumb-item v-if="route.path !== '/dashboard'">
              {{ route.meta.title || t('layout.pageFallback') }}
            </el-breadcrumb-item>
          </el-breadcrumb>
        </div>

        <div class="flex items-center gap-1.5 sm:gap-2">
          <el-button
            size="small"
            class="hidden md:inline-flex"
            aria-label="全局菜单搜索"
            @click="appStore.commandOpen = true"
          >
            <el-icon class="mr-1"><Search /></el-icon>
            <span>{{ t('layout.searchMenu') }}</span>
            <kbd class="ml-2 text-[10px] px-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">Ctrl+K</kbd>
          </el-button>

          <el-tooltip :content="t('layout.switchLang')" placement="bottom">
            <el-button circle text :aria-label="t('layout.switchLang')" @click="appStore.toggleLocale">
              <span class="text-xs font-semibold">{{ appStore.locale === 'zh-CN' ? 'EN' : '中' }}</span>
            </el-button>
          </el-tooltip>

          <el-tooltip :content="t('layout.toggleDark')" placement="bottom">
            <el-button circle text :aria-label="t('layout.toggleDark')" @click="appStore.dark = !appStore.dark">
              <el-icon :size="17">
                <Sunny v-if="appStore.dark" />
                <Moon v-else />
              </el-icon>
            </el-button>
          </el-tooltip>

          <el-tooltip :content="t('layout.toggleFullscreen')" placement="bottom">
            <el-button circle text :aria-label="t('layout.toggleFullscreen')" @click="toggleFullscreen">
              <el-icon :size="17"><FullScreen /></el-icon>
            </el-button>
          </el-tooltip>

          <NotifyBell />

          <el-tooltip :content="t('layout.settings')" placement="bottom">
            <el-button circle text :aria-label="t('layout.settings')" @click="appStore.settingsOpen = true">
              <el-icon :size="17"><Setting /></el-icon>
            </el-button>
          </el-tooltip>

          <el-dropdown trigger="click" @command="handleUserCommand">
            <div class="flex items-center gap-2 cursor-pointer pl-1">
              <el-avatar :size="28" :src="authStore.user?.avatar || undefined">
                {{ authStore.displayName.slice(0, 1).toUpperCase() }}
              </el-avatar>
              <span class="text-sm text-slate-700 dark:text-slate-200 hidden sm:inline">{{ authStore.displayName }}</span>
            </div>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="profile">{{ t('layout.profile') }}</el-dropdown-item>
                <el-dropdown-item divided command="logout">{{ t('layout.logout') }}</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </el-header>

      <TagsView v-if="appStore.showTagsView" />

      <el-main class="bg-slate-50 dark:bg-slate-950 p-4 sm:p-5 overflow-auto flex-1">
        <router-view v-slot="{ Component, route: currentRoute }">
          <keep-alive :include="tagsViewStore.cachedViews">
            <component :is="Component" :key="`${currentRoute.fullPath}-${tagsViewStore.getRefreshVersion(currentRoute.fullPath)}`" />
          </keep-alive>
        </router-view>
      </el-main>
    </el-container>

    <SettingsDrawer />
    <CommandPalette />
  </el-container>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import CommandPalette from '@/components/CommandPalette.vue';
import { resetDynamicRoutes } from '@/router';
import { useAppStore } from '@/store/modules/app';
import { useAuthStore } from '@/store/modules/auth';
import { useNotifyStore } from '@/store/modules/notify';
import { usePermissionStore, type MenuNode } from '@/store/modules/permission';
import { useTagsViewStore } from '@/store/modules/tagsView';
import NotifyBell from './components/NotifyBell.vue';
import SettingsDrawer from './components/SettingsDrawer.vue';
import SidebarItem from './components/SidebarItem.vue';
import TagsView from './components/TagsView.vue';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const appStore = useAppStore();
const authStore = useAuthStore();
const permissionStore = usePermissionStore();
const tagsViewStore = useTagsViewStore();
const notifyStore = useNotifyStore();

const sidebarMenus = computed<MenuNode[]>(() => [
  { id: 0, name: t('layout.dashboard'), path: '/dashboard', type: 2, icon: 'Odometer', visible: true },
  ...permissionStore.menus,
]);

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    void document.documentElement.requestFullscreen?.();
  } else {
    void document.exitFullscreen?.();
  }
}

async function handleUserCommand(cmd: string) {
  if (cmd === 'profile') {
    await router.push('/user/profile');
    return;
  }
  if (cmd === 'logout') {
    await authStore.logout();
    permissionStore.reset();
    tagsViewStore.reset();
    notifyStore.reset();
    resetDynamicRoutes();
    await router.replace('/login');
  }
}

onMounted(() => {
  appStore.syncViewport();
  window.addEventListener('resize', appStore.syncViewport);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', appStore.syncViewport);
});
</script>
