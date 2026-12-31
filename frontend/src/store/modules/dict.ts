import { defineStore } from 'pinia';
import { ref } from 'vue';
import http from '@/utils/request';

export interface DictItem {
  id: number;
  dictType: string;
  label: string;
  value: string;
  colorType: string;
  cssClass: string;
  sort: number;
  status: number;
}

export const useDictStore = defineStore('dict', () => {
  const dictMap = ref<Record<string, DictItem[]>>({});
  const inflight = new Map<string, Promise<DictItem[]>>();

  async function loadDict(dictType: string): Promise<DictItem[]> {
    if (dictMap.value[dictType]) return dictMap.value[dictType];
    const existing = inflight.get(dictType);
    if (existing) return existing;

    const promise = http
      .get<DictItem[]>('/system/dict/data/list-by-type', { dictType })
      .then((items) => {
        dictMap.value[dictType] = items;
        return items;
      })
      .finally(() => {
        inflight.delete(dictType);
      });
    inflight.set(dictType, promise);
    return promise;
  }

  function invalidate(dictType?: string) {
    if (dictType) {
      delete dictMap.value[dictType];
    } else {
      dictMap.value = {};
    }
  }

  return { dictMap, loadDict, invalidate };
});
