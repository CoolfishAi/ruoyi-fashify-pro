import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { SearchOutlined } from '@ant-design/icons';
import { Input, Modal, type InputRef } from 'antd';
import { useNavigate } from 'react-router-dom';
import { MenuIcon } from '@/components/MenuIcon';
import { useAppStore } from '@/store/app';
import { usePermissionStore, type MenuNode } from '@/store/permission';

interface PaletteItem {
  name: string;
  path: string;
  icon: string;
}

function flattenMenus(nodes: MenuNode[]): PaletteItem[] {
  const list: PaletteItem[] = [
    { name: '首页大盘', path: '/dashboard', icon: 'Odometer' },
    { name: '个人中心', path: '/user/profile', icon: 'User' },
  ];
  const seen = new Set<string>(list.map((item) => item.path));
  const walk = (arr: MenuNode[]) => {
    for (const node of arr) {
      if (node.type === 2 && node.path && !seen.has(node.path)) {
        seen.add(node.path);
        list.push({ name: node.name, path: node.path, icon: node.icon || '' });
      }
      if (node.children?.length) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return list;
}

export const CommandPalette: FC = () => {
  const commandOpen = useAppStore((state) => state.commandOpen);
  const setCommandOpen = useAppStore((state) => state.setCommandOpen);
  const menus = usePermissionStore((state) => state.menus);
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState('');
  const inputRef = useRef<InputRef>(null);

  const matches = useMemo(() => {
    const all = flattenMenus(menus);
    const kw = keyword.trim().toLowerCase();
    if (!kw) return all;
    return all.filter(
      (item) => item.name.toLowerCase().includes(kw) || item.path.toLowerCase().includes(kw)
    );
  }, [menus, keyword]);

  useEffect(() => {
    const onKeydown = (evt: KeyboardEvent) => {
      if ((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === 'k') {
        evt.preventDefault();
        setCommandOpen(!useAppStore.getState().commandOpen);
      } else if (evt.key === 'Escape' && useAppStore.getState().commandOpen) {
        setCommandOpen(false);
      }
    };
    window.addEventListener('keydown', onKeydown);
    return () => window.removeEventListener('keydown', onKeydown);
  }, [setCommandOpen]);

  const handleClose = () => {
    setCommandOpen(false);
    setKeyword('');
  };

  const handleNavigate = (path: string) => {
    setCommandOpen(false);
    setKeyword('');
    navigate(path);
  };

  return (
    <Modal
      open={commandOpen}
      onCancel={handleClose}
      width={520}
      footer={null}
      closable={false}
      centered
      className="command-palette-dialog"
      afterOpenChange={(open) => {
        if (open) {
          inputRef.current?.focus();
        }
      }}
    >
      <div className="space-y-3">
        <Input
          ref={inputRef}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="输入菜单名称或路径快速跳转 (Esc 关闭)"
          allowClear
          prefix={<SearchOutlined />}
        />

        <div className="max-h-72 overflow-y-auto flex flex-col gap-0.5">
          {matches.map((item) => (
            <button
              key={item.path}
              type="button"
              className="w-full flex items-center justify-between px-3 py-2.5 text-left border-0 border-b border-solid border-slate-100 dark:border-slate-800 last:border-b-0 bg-transparent text-inherit cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors"
              onClick={() => handleNavigate(item.path)}
            >
              <div className="flex items-center gap-2">
                {item.icon ? <MenuIcon name={item.icon} /> : null}
                <span className="text-sm font-medium">{item.name}</span>
              </div>
              <span className="text-xs text-slate-400">{item.path}</span>
            </button>
          ))}
          {matches.length === 0 && (
            <div className="py-8 text-center text-sm text-slate-400">未找到匹配菜单</div>
          )}
        </div>
      </div>
    </Modal>
  );
};
