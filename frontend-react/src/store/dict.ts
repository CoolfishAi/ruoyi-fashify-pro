import { create } from 'zustand';
import { getAdminApiSystemDictDataListByType, unwrapApi } from '@/api';

export interface DictItem {
  id: number;
  dictType: string;
  label: string;
  value: string;
  colorType: string;
  cssClass: string;
  sort: number;
  status: number;
  remark?: string;
  createTime?: string;
}

export interface DictState {
  dictMap: Record<string, DictItem[]>;
  version: number;
  loadDict: (dictType: string) => Promise<DictItem[]>;
  invalidate: (dictType?: string) => void;
}

const inflight = new Map<string, Promise<DictItem[]>>();

export const useDictStore = create<DictState>((set, get) => ({
  dictMap: {},
  version: 0,

  loadDict: (dictType) => {
    const cached = get().dictMap[dictType];
    if (cached) return Promise.resolve(cached);

    const existing = inflight.get(dictType);
    if (existing) return existing;

    const promise = unwrapApi(getAdminApiSystemDictDataListByType({ dictType }))
      .then((items) => {
        if (inflight.get(dictType) === promise) {
          set((state) => ({
            dictMap: { ...state.dictMap, [dictType]: items },
          }));
        }
        return items;
      })
      .finally(() => {
        if (inflight.get(dictType) === promise) {
          inflight.delete(dictType);
        }
      });

    inflight.set(dictType, promise);
    return promise;
  },

  invalidate: (dictType) => {
    if (dictType) {
      inflight.delete(dictType);
      set((state) => {
        const nextMap = { ...state.dictMap };
        delete nextMap[dictType];
        return { dictMap: nextMap, version: state.version + 1 };
      });
      return;
    }
    inflight.clear();
    set((state) => ({ dictMap: {}, version: state.version + 1 }));
  },
}));
