<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
      <div class="flex flex-wrap items-center gap-2">
        <el-radio-group v-model="query.folder" size="small" @change="handleSearch">
          <el-radio-button value="all">全部</el-radio-button>
          <el-radio-button v-for="f in folders" :key="f" :value="f">{{ f }}</el-radio-button>
        </el-radio-group>
        <el-input v-model="query.name" placeholder="搜索文件名" clearable style="width: 190px" @keyup.enter="handleSearch" />
        <el-button type="primary" @click="handleSearch">查询</el-button>
      </div>

      <div class="flex items-center gap-2">
        <el-radio-group v-model="viewMode" size="small">
          <el-radio-button value="grid">网格</el-radio-button>
          <el-radio-button value="table">列表</el-radio-button>
        </el-radio-group>
        <el-upload v-hasPermi="'infra:file:create'" :show-file-list="false" :http-request="handleUpload">
          <el-button type="primary">上传文件</el-button>
        </el-upload>
      </div>
    </div>

    <div v-if="viewMode === 'grid'" v-loading="loading" class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-4 min-h-[240px]">
      <div
        v-for="item in list"
        :key="item.id"
        class="border border-slate-200 dark:border-slate-800 rounded-lg p-3 flex flex-col justify-between hover:shadow-md transition-shadow"
      >
        <div class="h-28 bg-slate-100 dark:bg-slate-800 rounded flex items-center justify-center overflow-hidden mb-2">
          <el-image
            v-if="item.mimeType.startsWith('image/')"
            :src="item.url"
            :preview-src-list="[item.url]"
            fit="contain"
            class="h-full w-full"
          />
          <el-icon v-else :size="36" class="text-slate-400"><Document /></el-icon>
        </div>
        <div class="text-xs font-medium truncate" :title="item.name">{{ item.name }}</div>
        <div class="text-[11px] text-slate-400 mt-0.5">{{ formatSize(item.size) }} · {{ item.storage }}</div>
        <div class="flex items-center justify-between mt-2 pt-2 border-t dark:border-slate-800">
          <el-button type="primary" link size="small" @click="copyUrl(item.url)">复制链接</el-button>
          <el-popconfirm title="确认删除该文件？" @confirm="handleDelete(item.id)">
            <template #reference>
              <el-button v-hasPermi="'infra:file:delete'" type="danger" link size="small">删除</el-button>
            </template>
          </el-popconfirm>
        </div>
      </div>
      <div v-if="!loading && list.length === 0" class="col-span-full flex items-center justify-center text-slate-400 py-14">
        当前分组暂无文件，可点击右上角上传
      </div>
    </div>

    <el-table v-else v-loading="loading" :data="list" border stripe>
      <el-table-column prop="id" label="ID" width="75" />
      <el-table-column prop="name" label="文件名" min-width="200" show-overflow-tooltip />
      <el-table-column prop="folder" label="分组" width="110" />
      <el-table-column prop="mimeType" label="MIME" width="160" show-overflow-tooltip />
      <el-table-column label="大小" width="100">
        <template #default="{ row }">{{ formatSize(row.size) }}</template>
      </el-table-column>
      <el-table-column prop="storage" label="驱动" width="85" />
      <el-table-column label="上传时间" width="170">
        <template #default="{ row }">{{ row.createTime.replace('T', ' ').slice(0, 19) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="150" fixed="right">
        <template #default="{ row }">
          <el-button type="primary" link @click="copyUrl(row.url)">复制链接</el-button>
          <el-popconfirm title="确认删除该文件？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button v-hasPermi="'infra:file:delete'" type="danger" link>删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <ProPagination v-model:page="query.pageNo" v-model:limit="query.pageSize" :total="total" :page-sizes="[12, 24, 48]" @change="fetchList" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ElMessage, type UploadRequestOptions } from 'element-plus';
import {
  deleteAdminApiInfraFileDelete,
  getAdminApiInfraFileFolders,
  getAdminApiInfraFilePage,
  unwrapApi,
} from '@/api';
import ProPagination from '@/components/ProPagination.vue';
import { useTable } from '@/hooks/useTable';
import { uploadMultipart } from '@/utils/request';

defineOptions({ name: 'InfraFile' });

interface FileRow {
  id: number;
  name: string;
  url: string;
  mimeType: string;
  size: number;
  storage: string;
  folder: string;
  createTime: string;
}

const viewMode = ref<'grid' | 'table'>('grid');
const folders = ref<string[]>(['default', 'avatar', 'document', 'image']);

const { loading, list, total, query, fetchList, handleSearch, afterDelete } = useTable<
  FileRow,
  { folder: string; name: string }
>(
  (params, signal) =>
    unwrapApi(
      getAdminApiInfraFilePage(
        {
          pageNo: params.pageNo,
          pageSize: params.pageSize,
          folder: params.folder === 'all' ? undefined : params.folder,
          name: params.name || undefined,
        },
        { signal }
      )
    ),
  { folder: 'all', name: '' },
  12
);

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

async function copyUrl(url: string) {
  const full = url.startsWith('http') ? url : `${window.location.origin}${url}`;
  await navigator.clipboard?.writeText(full).catch(() => {});
  ElMessage.success('文件链接已复制');
}

async function handleUpload(opts: UploadRequestOptions) {
  const targetFolder = query.folder === 'all' ? 'default' : query.folder;
  await uploadMultipart('/infra/file/upload', opts.file, { folder: targetFolder });
  ElMessage.success('上传成功');
  await fetchList();
}

async function handleDelete(id: number) {
  await unwrapApi(deleteAdminApiInfraFileDelete({ id }));
  ElMessage.success('删除成功');
  afterDelete();
}

onMounted(async () => {
  folders.value = await unwrapApi(getAdminApiInfraFileFolders()).catch(() => folders.value);
  await fetchList();
});
</script>
