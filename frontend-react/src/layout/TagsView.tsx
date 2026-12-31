import type { FC } from 'react';
import { CloseOutlined, DownOutlined, ReloadOutlined } from '@ant-design/icons';
import { Button, Dropdown, type MenuProps } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTagsViewStore } from '@/store/tagsView';

export const TagsView: FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const visitedViews = useTagsViewStore((state) => state.visitedViews);
  const delView = useTagsViewStore((state) => state.delView);
  const delOthers = useTagsViewStore((state) => state.delOthers);
  const delAll = useTagsViewStore((state) => state.delAll);
  const triggerRefresh = useTagsViewStore((state) => state.triggerRefresh);

  const currentFullPath = `${location.pathname}${location.search}`;

  const handleClose = (path: string) => {
    const fallback = delView(path);
    if (location.pathname === path && fallback) {
      navigate(fallback.fullPath);
    }
  };

  const menuItems: MenuProps['items'] = [
    { key: 'refresh', label: '刷新当前页', icon: <ReloadOutlined /> },
    { key: 'others', label: '关闭其他标签' },
    { key: 'all', label: '关闭全部标签' },
  ];

  const handleMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'refresh') {
      triggerRefresh(currentFullPath);
    } else if (key === 'others') {
      delOthers(location.pathname);
    } else if (key === 'all') {
      delAll();
      navigate('/dashboard');
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border-0 border-b border-solid border-slate-200/80 dark:border-slate-800 px-4 py-1.5 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 overflow-x-auto min-w-0">
        {visitedViews.map((tab) => {
          const active = location.pathname === tab.path;
          return (
            <div
              key={tab.path}
              role="tab"
              tabIndex={0}
              aria-selected={active}
              onClick={() => navigate(tab.fullPath)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigate(tab.fullPath);
                }
              }}
              style={
                active
                  ? {
                      backgroundColor: 'var(--ant-color-primary, #1677ff)',
                      borderColor: 'var(--ant-color-primary, #1677ff)',
                    }
                  : undefined
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs cursor-pointer shrink-0 border border-solid transition-colors ${
                active
                  ? 'text-white'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
              }`}
            >
              <span>{tab.title}</span>
              {!tab.affix ? (
                <button
                  type="button"
                  aria-label="关闭标签"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClose(tab.path);
                  }}
                  className="inline-flex items-center justify-center p-0 border-0 bg-transparent text-inherit opacity-80 hover:opacity-100 cursor-pointer"
                >
                  <CloseOutlined className="text-[10px]" />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      <Dropdown menu={{ items: menuItems, onClick: handleMenuClick }} trigger={['click']}>
        <Button type="text" size="small" aria-label="标签操作" icon={<DownOutlined />} />
      </Dropdown>
    </div>
  );
};
