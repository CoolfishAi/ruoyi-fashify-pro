import { useEffect, useMemo, useState, type FC, type ReactNode } from 'react';
import {
  FullscreenExitOutlined,
  FullscreenOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MoonOutlined,
  SearchOutlined,
  SettingOutlined,
  SunOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { ProLayout, type MenuDataItem, type ProLayoutProps } from '@ant-design/pro-components';
import { Breadcrumb, Button, Dropdown, Tooltip, type MenuProps } from 'antd';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { CommandPalette } from '@/components/CommandPalette';
import { MenuIcon } from '@/components/MenuIcon';
import { NotifyBell } from '@/layout/NotifyBell';
import { SettingsDrawer } from '@/layout/SettingsDrawer';
import { TagsView } from '@/layout/TagsView';
import { useAppStore } from '@/store/app';
import { useAuthStore } from '@/store/auth';
import { useNotifyStore } from '@/store/notify';
import { usePermissionStore, type MenuNode } from '@/store/permission';
import { useTagsViewStore } from '@/store/tagsView';

type ProRouteItem = NonNullable<ProLayoutProps['route']>;

function buildProRoutes(nodes: MenuNode[]): ProRouteItem[] {
  return nodes
    .filter((node) => node.visible !== false && node.type !== 3)
    .map((node) => {
      const children = node.children?.length ? buildProRoutes(node.children) : [];
      const item: ProRouteItem = {
        path: node.path || `/menu-${node.id}`,
        name: node.name,
        icon: node.icon ? <MenuIcon name={node.icon} /> : undefined,
      };
      if (children.length > 0) {
        item.routes = children;
      }
      return item;
    });
}

function findMenuTitle(nodes: MenuNode[], pathname: string): string | undefined {
  for (const node of nodes) {
    if (node.path === pathname && node.name) return node.name;
    if (node.children?.length) {
      const found = findMenuTitle(node.children, pathname);
      if (found) return found;
    }
  }
  return undefined;
}

const BrandLogo: FC = () => (
  <span
    className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-white font-bold text-sm shrink-0"
    style={{ backgroundColor: 'var(--ant-color-primary, #1677ff)' }}
  >
    R
  </span>
);

export const MainLayout: FC = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const collapsed = useAppStore((state) => state.collapsed);
  const dark = useAppStore((state) => state.dark);
  const layout = useAppStore((state) => state.layout);
  const primaryColor = useAppStore((state) => state.primaryColor);
  const showTagsView = useAppStore((state) => state.showTagsView);
  const setCollapsed = useAppStore((state) => state.setCollapsed);
  const toggleCollapsed = useAppStore((state) => state.toggleCollapsed);
  const toggleDark = useAppStore((state) => state.toggleDark);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const setCommandOpen = useAppStore((state) => state.setCommandOpen);

  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const displayName = user?.nickname || user?.username || '用户';

  const menus = usePermissionStore((state) => state.menus);
  const resetPermission = usePermissionStore((state) => state.reset);
  const resetTagsView = useTagsViewStore((state) => state.reset);
  const resetNotify = useNotifyStore((state) => state.reset);

  const currentFullPath = `${location.pathname}${location.search}`;
  const refreshVersion = useTagsViewStore(
    (state) => state.refreshVersions[currentFullPath] ?? 0
  );

  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement)
  );

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const menuRoutes = useMemo<ProRouteItem>(() => {
    const dynamicNodes: MenuNode[] = [
      { id: 0, name: '首页大盘', path: '/dashboard', type: 2, icon: 'Odometer', visible: true },
      ...menus,
    ];
    return {
      path: '/',
      routes: buildProRoutes(dynamicNodes),
    };
  }, [menus]);

  const currentTitle = useMemo(() => {
    if (location.pathname === '/dashboard') return '首页大盘';
    if (location.pathname === '/user/profile') return '个人中心';
    return findMenuTitle(menus, location.pathname) || '页面';
  }, [menus, location.pathname]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  };

  const userMenuItems: MenuProps['items'] = [
    { key: 'profile', label: '个人中心', icon: <UserOutlined /> },
    { type: 'divider' },
    { key: 'logout', label: '退出登录', icon: <LogoutOutlined /> },
  ];

  const handleUserMenuClick: MenuProps['onClick'] = async ({ key }) => {
    if (key === 'profile') {
      navigate('/user/profile');
      return;
    }
    if (key === 'logout') {
      await logout();
      resetPermission();
      resetTagsView();
      resetNotify();
      navigate('/login', { replace: true });
    }
  };

  return (
    <>
      <ProLayout
        title="RuoYi-Fastify-Pro"
        logo={<BrandLogo />}
        layout={layout}
        navTheme={dark ? 'realDark' : 'light'}
        fixedHeader
        fixSiderbar
        collapsed={collapsed}
        onCollapse={setCollapsed}
        collapsedButtonRender={false}
        route={menuRoutes}
        location={{ pathname: location.pathname }}
        contentStyle={{ padding: 0, minHeight: 'calc(100vh - 56px)' }}
        token={{
          colorPrimary: primaryColor,
          bgLayout: dark ? '#0b1120' : '#f5f7fa',
          header: {
            colorBgHeader: dark ? '#0f172a' : '#ffffff',
            colorHeaderTitle: dark ? '#f8fafc' : '#0f172a',
            colorTextMenu: dark ? '#cbd5e1' : '#334155',
            colorTextMenuSelected: primaryColor,
            colorTextRightActionsItem: dark ? '#cbd5e1' : '#475569',
            heightLayoutHeader: 56,
          },
          sider: {
            colorMenuBackground: dark ? '#0f172a' : '#ffffff',
            colorTextMenu: dark ? '#cbd5e1' : '#334155',
            colorTextMenuSelected: primaryColor,
            colorTextMenuItemHover: primaryColor,
            colorBgMenuItemSelected: dark ? 'rgba(22, 119, 255, 0.16)' : 'rgba(22, 119, 255, 0.08)',
            colorTextMenuTitle: dark ? '#f8fafc' : '#0f172a',
          },
        }}
        onMenuHeaderClick={() => navigate('/dashboard')}
        menuItemRender={(item: MenuDataItem, dom: ReactNode) => {
          const targetPath = item.path;
          if (!targetPath || /^https?:\/\//.test(targetPath)) {
            return dom;
          }
          return (
            <Link
              to={targetPath}
              onClick={(e) => {
                e.preventDefault();
                navigate(targetPath);
              }}
            >
              {dom}
            </Link>
          );
        }}
        headerContentRender={(_props, defaultDom) => {
          if (layout === 'top') {
            return defaultDom;
          }
          return (
            <div className="flex items-center gap-3 min-w-0 pl-1">
              <Button
                type="text"
                aria-label="切换侧边栏"
                onClick={toggleCollapsed}
                icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              />
              <Breadcrumb
                className="hidden sm:flex"
                items={
                  location.pathname === '/dashboard'
                    ? [{ title: '首页' }]
                    : [
                        { title: <Link to="/dashboard">首页</Link> },
                        { title: currentTitle },
                      ]
                }
              />
            </div>
          );
        }}
        actionsRender={() => [
          <Button
            key="search"
            size="small"
            aria-label="全局菜单搜索"
            className="hidden md:inline-flex items-center"
            icon={<SearchOutlined />}
            onClick={() => setCommandOpen(true)}
          >
            <span>搜索菜单</span>
            <kbd className="ml-1.5 text-[10px] px-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
              Ctrl+K
            </kbd>
          </Button>,
          <Tooltip key="theme" title="切换暗色模式" placement="bottom">
            <Button
              type="text"
              shape="circle"
              aria-label="切换暗色模式"
              onClick={toggleDark}
              icon={dark ? <SunOutlined /> : <MoonOutlined />}
            />
          </Tooltip>,
          <Tooltip key="fullscreen" title="全屏切换" placement="bottom">
            <Button
              type="text"
              shape="circle"
              aria-label="全屏切换"
              onClick={toggleFullscreen}
              icon={isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
            />
          </Tooltip>,
          <NotifyBell key="notify" />,
          <Tooltip key="settings" title="界面设置" placement="bottom">
            <Button
              type="text"
              shape="circle"
              aria-label="界面设置"
              onClick={() => setSettingsOpen(true)}
              icon={<SettingOutlined />}
            />
          </Tooltip>,
        ]}
        avatarProps={{
          src: user?.avatar || undefined,
          size: 'small',
          title: displayName,
          style: { backgroundColor: primaryColor },
          children: displayName.slice(0, 1).toUpperCase(),
          render: (_props, dom) => (
            <Dropdown menu={{ items: userMenuItems, onClick: handleUserMenuClick }} trigger={['click']}>
              <div className="flex items-center cursor-pointer">{dom}</div>
            </Dropdown>
          ),
        }}
      >
        <div className="flex flex-col min-h-[calc(100vh-56px)]">
          {showTagsView ? <TagsView /> : null}
          <main className="p-4 sm:p-5 flex-1 min-w-0">
            <div key={`${currentFullPath}-${refreshVersion}`}>
              <Outlet />
            </div>
          </main>
        </div>
      </ProLayout>

      <SettingsDrawer />
      <CommandPalette />
    </>
  );
};

export default MainLayout;
