import { computed, onMounted, watch } from 'vue';
import { useDictStore, type DictItem } from '@/store/modules/dict';

export function useDict(dictType: string) {
  const store = useDictStore();
  const options = computed<DictItem[]>(() => store.dictMap[dictType] ?? []);

  onMounted(() => {
    void store.loadDict(dictType);
  });

  watch(
    () => store.version,
    () => {
      if (!store.dictMap[dictType]) {
        void store.loadDict(dictType);
      }
    }
  );

  function getItem(value: string | number | boolean | null | undefined) {
    if (value === null || value === undefined) return undefined;
    const str = String(value);
    return options.value.find((item) => item.value === str);
  }

  return { options, getItem };
}
