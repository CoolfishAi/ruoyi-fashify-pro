import type { FC } from 'react';
import { Tag } from 'antd';
import { useDict } from '@/hooks/useDict';

export type DictTagColor = 'processing' | 'success' | 'warning' | 'error' | 'default';

const DICT_COLOR_MAP: Record<string, DictTagColor> = {
  primary: 'processing',
  success: 'success',
  warning: 'warning',
  danger: 'error',
  info: 'default',
};

export function mapDictColor(colorType?: string | null): DictTagColor {
  if (!colorType || !Object.hasOwn(DICT_COLOR_MAP, colorType)) {
    return 'default';
  }
  return DICT_COLOR_MAP[colorType];
}

export interface DictTagProps {
  type: string;
  value: string | number | boolean | null | undefined;
}

export const DictTag: FC<DictTagProps> = ({ type, value }) => {
  const { getItem } = useDict(type);
  const item = getItem(value);
  const label = item?.label ?? String(value ?? '');

  return <Tag color={mapDictColor(item?.colorType)}>{label}</Tag>;
};
