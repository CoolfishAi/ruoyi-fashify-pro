import type { CSSProperties, FC } from 'react';
import { Select } from 'antd';
import { useDict } from '@/hooks/useDict';

export interface DictSelectProps {
  type: string;
  value?: string | number;
  onChange?: (val: string | number | undefined) => void;
  valueType?: 'number' | 'string';
  placeholder?: string;
  allowClear?: boolean;
  style?: CSSProperties;
  className?: string;
}

export const DictSelect: FC<DictSelectProps> = ({
  type,
  value,
  onChange,
  valueType = 'number',
  placeholder = '请选择',
  allowClear = true,
  style,
  className,
}) => {
  const { options } = useDict(type);

  const selectOptions = options.map((item) => ({
    label: item.label,
    value: valueType === 'number' ? Number(item.value) : item.value,
  }));

  const handleChange = (val: string | number | undefined) => {
    onChange?.(val === '' || val === null ? undefined : val);
  };

  return (
    <Select
      value={value}
      onChange={handleChange}
      options={selectOptions}
      placeholder={placeholder}
      allowClear={allowClear}
      className={className}
      style={{ width: '100%', ...style }}
    />
  );
};
