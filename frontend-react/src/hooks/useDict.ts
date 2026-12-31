import { useCallback, useEffect } from 'react';
import { useDictStore, type DictItem } from '@/store/dict';

const EMPTY_DICT_ITEMS: DictItem[] = [];

export function useDict(dictType: string): {
  options: DictItem[];
  getItem: (value: string | number | boolean | null | undefined) => DictItem | undefined;
} {
  const options = useDictStore((state) => state.dictMap[dictType]) ?? EMPTY_DICT_ITEMS;
  const version = useDictStore((state) => state.version);
  const loadDict = useDictStore((state) => state.loadDict);

  useEffect(() => {
    if (!dictType) return;
    if (!useDictStore.getState().dictMap[dictType]) {
      void loadDict(dictType).catch(() => {});
    }
  }, [dictType, version, loadDict]);

  const getItem = useCallback(
    (value: string | number | boolean | null | undefined): DictItem | undefined => {
      if (value === null || value === undefined) return undefined;
      const str = String(value);
      return options.find((item) => item.value === str);
    },
    [options]
  );

  return { options, getItem };
}
