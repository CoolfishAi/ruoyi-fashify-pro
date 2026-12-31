import { useMemo, useState, type FC } from 'react';
import { Input, Popover } from 'antd';
import { ICON_PRESETS, MenuIcon } from '@/components/MenuIcon';

export interface IconPickerProps {
  value?: string;
  onChange?: (value: string) => void;
}

export const IconPicker: FC<IconPickerProps> = ({ value = '', onChange }) => {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');

  const filteredIcons = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return ICON_PRESETS;
    return ICON_PRESETS.filter((name) => name.toLowerCase().includes(kw));
  }, [keyword]);

  const handleSelect = (name: string) => {
    onChange?.(name);
    setOpen(false);
  };

  const content = (
    <div className="space-y-2">
      <Input
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        placeholder="搜索图标名称"
        allowClear
        size="small"
      />
      <div className="grid grid-cols-5 gap-1.5 max-h-56 overflow-y-auto pt-1">
        {filteredIcons.map((name) => {
          const active = value === name;
          return (
            <button
              key={name}
              type="button"
              title={name}
              className={`flex flex-col items-center justify-center p-2 rounded border border-solid text-xs cursor-pointer transition-colors hover:bg-blue-50 dark:hover:bg-slate-800 ${
                active
                  ? 'border-blue-500 text-blue-600 bg-blue-50 dark:bg-slate-800'
                  : 'border-slate-200 dark:border-slate-700 bg-transparent text-inherit'
              }`}
              onClick={() => handleSelect(name)}
            >
              <MenuIcon name={name} className="text-[18px]" />
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      placement="bottomLeft"
      trigger="click"
      styles={{ container: { width: 340 } }}
      content={content}
    >
      <Input
        value={value}
        readOnly
        placeholder="选择菜单图标"
        className="cursor-pointer"
        prefix={<MenuIcon name={value || 'Grid'} />}
      />
    </Popover>
  );
};
