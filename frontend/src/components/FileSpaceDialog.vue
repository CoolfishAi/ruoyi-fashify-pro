<template>
  <el-dialog :model-value="modelValue" title="文件空间选择" width="760px" @update:model-value="emit('update:modelValue', $event)">
    <div class="flex items-center justify-between gap-2 mb-4">
      <div class="flex items-center gap-2">
        <el-select v-model="folder" style="width: 140px" @change="fetchFiles">
          <el-option label="全部分组" value="all" />
          <el-option v-for="f in folders" :key="f" :label="f" :value="f" />
        </el-select>
        <el-input v-model="name" placeholder="文件名搜索" clearable style="width: 180px" @keyup.enter="fetchFiles" />
        <el-button @click="fetchFiles">查询</el-button>
      </div>
      <el-upload v-hasPermi="'infra:file:create'" :show-file-list="false" :http-request="handleUpload">
        <el-button type="primary">上传新文件</el-button>
      </el-upload>
    </div>

    <div v-loading="loading" class="grid grid-cols-2 sm:grid-cols-4 gap-3 min-h-[220px]">
      <div
        v-for="item in files"
        :key="item.id"
        class="border rounded-lg p-2 cursor-pointer transition-all hover:border-blue-500"
        :class="selected?.id === item.id ? 'border-blue-500 ring-2 ring-blue-200 dark:ring-blue-900' : 'border-slate-200 dark:border-slate-700'"
        @click="selected = item"
      >
        <div class="h-24 bg-slate-100 dark:bg-slate-800 rounded flex items-center justify-center overflow-hidden mb-2">
          <img v-if="item.mimeType.startsWith('image/')" :src="item.url" :alt="item.name" class="max-h-full max-w-full object-contain" />
          <el-icon v-else :size="32" class="text-slate-400"><Document /></el-icon>
        </div>
        <div class="text-xs truncate font-medium" :title="item.name">{{ item.name }}</div>
        <div class="text-[11px] text-slate-400">{{ Math.max(1, Math.round(item.size / 1024)) }} KB</div>
      </div>
      <div v-if="!loading && files.length === 0" class="col-span-full flex items-center justify-center text-slate-400 text-sm">
        当前分组暂无文件
      </div>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :disabled="!selected" @click="confirmPick">选择该文件</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { ElMessage, type UploadRequestOptions } from 'element-plus';
import { getAdminApiInfraFileFolders, getAdminApiInfraFilePage, unwrapApi } from '@/api';
import { uploadMultipart } from '@/utils/request';

export interface FileSpaceItem {
  id: number;
  name: string;
  url: string;
  mimeType: string;
  size: number;
  folder: string;
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    defaultFolder?: string;
  }>(),
  { defaultFolder: 'all' }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'select', file: FileSpaceItem): void;
}>();

const loading = ref(false);
const folder = ref(props.defaultFolder);
const name = ref('');
const folders = ref<string[]>(['default', 'avatar', 'document', 'image']);
const files = ref<FileSpaceItem[]>([]);
const selected = ref<FileSpaceItem | null>(null);

async function fetchFiles() {
  loading.value = true;
  try {
    const [folderList, page] = await Promise.all([
      unwrapApi(getAdminApiInfraFileFolders()),
      unwrapApi(
        getAdminApiInfraFilePage({
          pageNo: 1,
          pageSize: 16,
          folder: folder.value === 'all' ? undefined : folder.value,
          name: name.value || undefined,
        })
      ),
    ]);
    folders.value = folderList;
    files.value = page.list;
  } finally {
    loading.value = false;
  }
}

async function handleUpload(opts: UploadRequestOptions) {
  const targetFolder = folder.value === 'all' ? 'default' : folder.value;
  const uploaded = await uploadMultipart<FileSpaceItem>('/infra/file/upload', opts.file, { folder: targetFolder });
  ElMessage.success('上传成功');
  selected.value = uploaded;
  await fetchFiles();
}

function confirmPick() {
  if (!selected.value) return;
  emit('select', selected.value);
  emit('update:modelValue', false);
}

watch(
  () => props.modelValue,
  (val) => {
    if (val) void fetchFiles();
  }
);
</script>
