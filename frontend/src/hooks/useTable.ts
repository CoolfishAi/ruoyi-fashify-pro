import { onBeforeUnmount, reactive, ref } from 'vue';
import type { PageData } from '@/utils/request';

export interface BasePageQuery {
  pageNo: number;
  pageSize: number;
}

export function useTable<TItem, TFilter extends Record<string, unknown>>(
  fetcher: (params: TFilter & BasePageQuery, signal?: AbortSignal) => Promise<PageData<TItem>>,
  initialFilter: TFilter,
  defaultPageSize = 10
) {
  const loading = ref(false);
  const list = ref<TItem[]>([]);
  const total = ref(0);
  const query = reactive({
    ...initialFilter,
    pageNo: 1,
    pageSize: defaultPageSize,
  }) as TFilter & BasePageQuery;

  let controller: AbortController | null = null;

  async function fetchList() {
    if (controller) controller.abort();
    controller = new AbortController();
    loading.value = true;
    try {
      const res = await fetcher({ ...query } as TFilter & BasePageQuery, controller.signal);
      list.value = res.list as TItem[];
      total.value = res.total;
    } finally {
      loading.value = false;
    }
  }

  function handleSearch() {
    query.pageNo = 1;
    void fetchList();
  }

  function handleReset() {
    Object.assign(query, initialFilter, { pageNo: 1, pageSize: defaultPageSize });
    void fetchList();
  }

  function handlePageChange(page: number) {
    query.pageNo = page;
    void fetchList();
  }

  function handleSizeChange(size: number) {
    query.pageSize = size;
    query.pageNo = 1;
    void fetchList();
  }

  function afterDelete(deletedCount = 1) {
    if (list.value.length <= deletedCount && query.pageNo > 1) {
      query.pageNo -= 1;
    }
    void fetchList();
  }

  onBeforeUnmount(() => {
    controller?.abort();
  });

  return {
    loading,
    list,
    total,
    query,
    fetchList,
    handleSearch,
    handleReset,
    handlePageChange,
    handleSizeChange,
    afterDelete,
  };
}
