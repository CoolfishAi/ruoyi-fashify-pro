import type { FC } from 'react';
import { CheckOutlined } from '@ant-design/icons';
import { Drawer, Segmented, Switch } from 'antd';
import {
  THEME_COLORS,
  useAppStore,
  type AppComponentSize,
  type AppLayoutMode,
} from '@/store/app';

export const SettingsDrawer: FC = () => {
  const open = useAppStore((state) => state.settingsOpen);
  const dark = useAppStore((state) => state.dark);
  const primaryColor = useAppStore((state) => state.primaryColor);
  const size = useAppStore((state) => state.size);
  const layout = useAppStore((state) => state.layout);
  const showTagsView = useAppStore((state) => state.showTagsView);

  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const setDark = useAppStore((state) => state.setDark);
  const setPrimaryColor = useAppStore((state) => state.setPrimaryColor);
  const setSize = useAppStore((state) => state.setSize);
  const setLayout = useAppStore((state) => state.setLayout);
  const setShowTagsView = useAppStore((state) => state.setShowTagsView);

  return (
    <Drawer
      title="界面设置"
      open={open}
      size={320}
      onClose={() => setSettingsOpen(false)}
    >
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">深色模式</span>
          <Switch checked={dark} onChange={setDark} />
        </div>

        <div>
          <div className="text-sm font-medium mb-2.5">导航布局</div>
          <Segmented<AppLayoutMode>
            block
            value={layout}
            onChange={setLayout}
            options={[
              { label: '混合', value: 'mix' },
              { label: '侧边', value: 'side' },
              { label: '顶部', value: 'top' },
            ]}
          />
        </div>

        <div>
          <div className="text-sm font-medium mb-2.5">主题主色</div>
          <div className="flex items-center gap-2.5 flex-wrap">
            {THEME_COLORS.map((color) => {
              const active = primaryColor === color.value;
              return (
                <button
                  key={color.value}
                  type="button"
                  title={color.name}
                  aria-label={color.name}
                  onClick={() => setPrimaryColor(color.value)}
                  style={{ backgroundColor: color.value }}
                  className={`w-7 h-7 rounded-full border-2 cursor-pointer flex items-center justify-center text-white transition-transform ${
                    active
                      ? 'border-slate-900 dark:border-white scale-110 shadow-sm'
                      : 'border-transparent hover:scale-105'
                  }`}
                >
                  {active ? <CheckOutlined className="text-xs" /> : null}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="text-sm font-medium mb-2.5">组件尺寸</div>
          <Segmented<AppComponentSize>
            block
            value={size}
            onChange={setSize}
            options={[
              { label: '紧凑', value: 'small' },
              { label: '默认', value: 'middle' },
              { label: '宽松', value: 'large' },
            ]}
          />
        </div>

        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">显示多标签栏</span>
          <Switch checked={showTagsView} onChange={setShowTagsView} />
        </div>
      </div>
    </Drawer>
  );
};
