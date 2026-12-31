<template>
  <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
    <!-- Table Picker -->
    <div class="lg:col-span-3 bg-white dark:bg-slate-900 rounded-xl p-4 shadow-sm border border-slate-200/70 dark:border-slate-800">
      <div class="flex items-center justify-between mb-3">
        <span class="font-semibold text-sm">PostgreSQL 数据表</span>
        <el-button link type="primary" size="small" @click="loadTables">刷新</el-button>
      </div>
      <el-input v-model="tableFilter" placeholder="筛选表名" clearable size="small" class="mb-3" />
      <div v-loading="tablesLoading" class="space-y-1 max-h-[560px] overflow-y-auto">
        <button
          v-for="t in filteredTables"
          :key="t.tableName"
          type="button"
          class="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left text-xs transition-colors"
          :class="
            selectedTable === t.tableName
              ? 'bg-blue-600 text-white'
              : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
          "
          @click="previewTable(t.tableName)"
        >
          <span class="font-mono truncate">{{ t.tableName }}</span>
          <span class="opacity-75">{{ t.columnCount }} 列</span>
        </button>
      </div>
    </div>

    <!-- Preview Area -->
    <div class="lg:col-span-9 bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
      <div v-if="!preview" class="py-24 text-center text-slate-400 text-sm">
        请从左侧选择一张 PostgreSQL 表，自动生成 Drizzle Schema、Fastify 路由、Vue 3 页面与菜单 SQL
      </div>
      <div v-else v-loading="previewLoading">
        <div class="flex items-center justify-between mb-3">
          <div>
            <h2 class="font-semibold text-base font-mono">{{ preview.tableName }}</h2>
            <span class="text-xs text-slate-400">共 {{ preview.columns.length }} 个字段，生成 {{ preview.files.length }} 个标准模板文件</span>
          </div>
          <el-button type="primary" size="small" @click="copyActiveCode">复制当前文件代码</el-button>
        </div>

        <el-tabs v-model="activeFile">
          <el-tab-pane v-for="file in preview.files" :key="file.filename" :label="file.filename.split('/').pop()" :name="file.filename">
            <div class="text-xs text-slate-400 font-mono mb-2">{{ file.filename }}</div>
            <pre class="bg-slate-950 text-slate-100 p-4 rounded-lg text-xs overflow-auto max-h-[480px] leading-relaxed"><code>{{ file.content }}</code></pre>
          </el-tab-pane>
        </el-tabs>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { getAdminApiInfraCodegenPreview, getAdminApiInfraCodegenTables, unwrapApi } from '@/api';

defineOptions({ name: 'InfraCodegen' });

interface TableSummary {
  tableName: string;
  columnCount: number;
}

interface PreviewResponse {
  tableName: string;
  columns: Array<{ columnName: string; dataType: string; isNullable: boolean; maxLength: number | null }>;
  files: Array<{ filename: string; language: string; content: string }>;
}

const tablesLoading = ref(false);
const previewLoading = ref(false);
const tables = ref<TableSummary[]>([]);
const tableFilter = ref('');
const selectedTable = ref('');
const preview = ref<PreviewResponse | null>(null);
const activeFile = ref('');

const filteredTables = computed(() => {
  const kw = tableFilter.value.trim().toLowerCase();
  if (!kw) return tables.value;
  return tables.value.filter((t) => t.tableName.toLowerCase().includes(kw));
});

async function loadTables() {
  tablesLoading.value = true;
  try {
    tables.value = await unwrapApi(getAdminApiInfraCodegenTables());
    if (!selectedTable.value && tables.value.length > 0) {
      await previewTable(tables.value[0].tableName);
    }
  } finally {
    tablesLoading.value = false;
  }
}

async function previewTable(tableName: string) {
  selectedTable.value = tableName;
  previewLoading.value = true;
  try {
    const res = await unwrapApi(getAdminApiInfraCodegenPreview({ tableName }));
    preview.value = res;
    activeFile.value = res.files[0]?.filename ?? '';
  } finally {
    previewLoading.value = false;
  }
}

async function copyActiveCode() {
  const file = preview.value?.files.find((f) => f.filename === activeFile.value);
  if (!file) return;
  await navigator.clipboard?.writeText(file.content).catch(() => {});
  ElMessage.success(`已复制 ${file.filename}`);
}

onMounted(() => {
  void loadTables();
});
</script>
