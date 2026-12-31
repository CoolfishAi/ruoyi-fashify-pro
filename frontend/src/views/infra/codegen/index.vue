<template>
  <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
    <!-- Table Picker -->
    <div class="lg:col-span-3 bg-white dark:bg-slate-900 rounded-xl p-4 shadow-sm border border-slate-200/70 dark:border-slate-800">
      <div class="flex items-center justify-between mb-3">
        <span class="font-semibold text-sm">{{ t('codegen.pgTables') }}</span>
        <el-button link type="primary" size="small" @click="loadTables">{{ t('common.refresh') }}</el-button>
      </div>
      <el-input v-model="tableFilter" :placeholder="t('codegen.filterPlaceholder')" clearable size="small" class="mb-3" />
      <div v-loading="tablesLoading" class="space-y-1 max-h-[560px] overflow-y-auto">
        <button
          v-for="item in filteredTables"
          :key="item.tableName"
          type="button"
          class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-xs transition-colors"
          :class="
            selectedTable === item.tableName
              ? 'bg-blue-600 text-white'
              : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
          "
          @click="previewTable(item.tableName)"
        >
          <span class="font-mono truncate">{{ item.tableName }}</span>
          <span class="flex items-center gap-1 shrink-0">
            <span
              v-if="item.imported"
              class="px-1.5 py-0.5 rounded text-[10px]"
              :class="selectedTable === item.tableName ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'"
            >
              已配
            </span>
            <span class="opacity-75">{{ item.columnCount }} 列</span>
          </span>
        </button>
      </div>
    </div>

    <!-- Preview Area -->
    <div class="lg:col-span-9 bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
      <div v-if="!preview" class="py-24 text-center text-slate-400 text-sm">
        {{ t('codegen.emptyHint') }}
      </div>
      <div v-else v-loading="previewLoading">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <div class="flex items-center gap-2">
              <h2 class="font-semibold text-base font-mono">{{ preview.tableName }}</h2>
              <el-tag v-if="preview.tableId" size="small" type="success">已持久化配置 #{{ preview.tableId }}</el-tag>
              <el-tag v-else size="small" type="info">实时预览</el-tag>
            </div>
            <span class="text-xs text-slate-400">共 {{ preview.columns.length }} 个字段，生成 {{ preview.files.length }} 个标准模板文件</span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <el-button
              v-if="!preview.tableId"
              v-hasPermi="'infra:codegen:create'"
              type="success"
              size="small"
              :loading="mutating"
              @click="handleImportCurrent"
            >
              {{ t('codegen.importSelected') }}
            </el-button>
            <template v-else>
              <el-button
                v-hasPermi="'infra:codegen:update'"
                type="warning"
                plain
                size="small"
                @click="openConfigDrawer(preview.tableId)"
              >
                {{ t('codegen.editConfig') }}
              </el-button>
              <el-button
                v-hasPermi="'infra:codegen:update'"
                size="small"
                :loading="mutating"
                @click="handleSync(preview.tableId)"
              >
                {{ t('codegen.syncSchema') }}
              </el-button>
              <el-popconfirm title="确认删除已保存的代码生成配置？" @confirm="handleDeleteConfig(preview.tableId)">
                <template #reference>
                  <el-button v-hasPermi="'infra:codegen:delete'" type="danger" plain size="small">
                    {{ t('codegen.deleteConfig') }}
                  </el-button>
                </template>
              </el-popconfirm>
            </template>
            <el-button
              v-hasPermi="'infra:codegen:download'"
              type="primary"
              plain
              size="small"
              @click="handleDownloadZip"
            >
              {{ t('codegen.downloadZip') }}
            </el-button>
            <el-button type="primary" size="small" @click="copyActiveCode">{{ t('codegen.copyActive') }}</el-button>
          </div>
        </div>

        <el-tabs v-model="activeFile">
          <el-tab-pane v-for="file in preview.files" :key="file.filename" :label="file.filename.split('/').pop()" :name="file.filename">
            <div class="text-xs text-slate-400 font-mono mb-2">{{ file.filename }}</div>
            <pre class="bg-slate-950 text-slate-100 p-4 rounded-lg text-xs overflow-auto max-h-[500px] leading-relaxed"><code>{{ file.content }}</code></pre>
          </el-tab-pane>
        </el-tabs>
      </div>
    </div>

    <!-- Table & Column Config Drawer -->
    <el-drawer v-model="configOpen" title="表与字段生成配置" size="920px" destroy-on-close>
      <div v-if="editTable" v-loading="configLoading" class="space-y-4">
        <el-form :model="editTable" label-width="100px" size="small" class="grid grid-cols-1 md:grid-cols-2 gap-x-4">
          <el-form-item label="表注释">
            <el-input v-model="editTable.tableComment" />
          </el-form-item>
          <el-form-item label="模块目录">
            <el-input v-model="editTable.moduleName" placeholder="如 biz / system / infra" />
          </el-form-item>
          <el-form-item label="路由业务名">
            <el-input v-model="editTable.businessName" placeholder="kebab-case" />
          </el-form-item>
          <el-form-item label="类名 (Pascal)">
            <el-input v-model="editTable.className" placeholder="如 BizOrder" />
          </el-form-item>
          <el-form-item label="模板类型">
            <el-radio-group v-model="editTable.templateType">
              <el-radio-button value="crud">分页 CRUD</el-radio-button>
              <el-radio-button value="tree">树形结构</el-radio-button>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="多租户表">
            <el-switch v-model="editTable.isTenantScoped" />
          </el-form-item>
        </el-form>

        <el-table :data="editColumns" border stripe size="small" max-height="460">
          <el-table-column prop="columnName" label="列名" width="135" fixed />
          <el-table-column label="字段标签" width="130">
            <template #default="{ row }">
              <el-input v-model="row.columnComment" size="small" />
            </template>
          </el-table-column>
          <el-table-column label="TS 类型" width="105">
            <template #default="{ row }">
              <el-select v-model="row.tsType" size="small">
                <el-option label="string" value="string" />
                <el-option label="number" value="number" />
                <el-option label="boolean" value="boolean" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="表单控件" width="115">
            <template #default="{ row }">
              <el-select v-model="row.htmlType" size="small">
                <el-option v-for="ht in HTML_TYPES" :key="ht" :label="ht" :value="ht" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="字典类型" width="140">
            <template #default="{ row }">
              <el-input v-model="row.dictType" size="small" placeholder="可选" />
            </template>
          </el-table-column>
          <el-table-column label="查询" width="55" align="center">
            <template #default="{ row }">
              <el-checkbox v-model="row.listOperation" />
            </template>
          </el-table-column>
          <el-table-column label="条件" width="88">
            <template #default="{ row }">
              <el-select v-model="row.listOperationCondition" size="small">
                <el-option label="=" value="=" />
                <el-option label="LIKE" value="LIKE" />
                <el-option label=">=" value=">=" />
                <el-option label="<=" value="<=" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="列表" width="55" align="center">
            <template #default="{ row }">
              <el-checkbox v-model="row.listOperationResult" />
            </template>
          </el-table-column>
          <el-table-column label="新增" width="55" align="center">
            <template #default="{ row }">
              <el-checkbox v-model="row.createOperation" />
            </template>
          </el-table-column>
          <el-table-column label="编辑" width="55" align="center">
            <template #default="{ row }">
              <el-checkbox v-model="row.updateOperation" />
            </template>
          </el-table-column>
        </el-table>
      </div>
      <template #footer>
        <el-button @click="configOpen = false">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="savingConfig" @click="handleSaveConfig">{{ t('common.save') }}</el-button>
      </template>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import {
  deleteAdminApiInfraCodegenDelete,
  getAdminApiInfraCodegenDetail,
  getAdminApiInfraCodegenPreview,
  getAdminApiInfraCodegenTables,
  postAdminApiInfraCodegenImport,
  postAdminApiInfraCodegenSync,
  putAdminApiInfraCodegenUpdate,
  unwrapApi,
} from '@/api';
import { downloadBlob } from '@/utils/request';

defineOptions({ name: 'InfraCodegen' });

const { t } = useI18n();
const HTML_TYPES = ['input', 'textarea', 'select', 'radio', 'switch', 'datetime', 'number'] as const;

interface TableSummary {
  tableName: string;
  columnCount: number;
  tableComment: string;
  imported: boolean;
  tableId: number | null;
}

interface PreviewResponse {
  tableId: number | null;
  tableName: string;
  columns: Array<{ columnName: string; columnComment: string; dataType: string; isNullable: boolean; maxLength: number | null }>;
  files: Array<{ filename: string; language: string; content: string }>;
}

interface EditableTable {
  id: number;
  tableComment: string;
  moduleName: string;
  businessName: string;
  className: string;
  author: string;
  templateType: 'crud' | 'tree';
  isTenantScoped: boolean;
  remark: string;
}

interface EditableColumn {
  id: number;
  columnName: string;
  columnComment: string;
  tsType: 'string' | 'number' | 'boolean';
  nullable: boolean;
  htmlType: (typeof HTML_TYPES)[number];
  dictType: string;
  listOperation: boolean;
  listOperationCondition: '=' | 'LIKE' | '>=' | '<=';
  listOperationResult: boolean;
  createOperation: boolean;
  updateOperation: boolean;
}

const tablesLoading = ref(false);
const previewLoading = ref(false);
const mutating = ref(false);
const tables = ref<TableSummary[]>([]);
const tableFilter = ref('');
const selectedTable = ref('');
const preview = ref<PreviewResponse | null>(null);
const activeFile = ref('');

const configOpen = ref(false);
const configLoading = ref(false);
const savingConfig = ref(false);
const editTable = ref<EditableTable | null>(null);
const editColumns = ref<EditableColumn[]>([]);

const filteredTables = computed(() => {
  const kw = tableFilter.value.trim().toLowerCase();
  if (!kw) return tables.value;
  return tables.value.filter((item) => item.tableName.toLowerCase().includes(kw));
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
    if (!res.files.some((f) => f.filename === activeFile.value)) {
      activeFile.value = res.files[0]?.filename ?? '';
    }
  } finally {
    previewLoading.value = false;
  }
}

async function handleImportCurrent() {
  if (!selectedTable.value) return;
  mutating.value = true;
  try {
    await unwrapApi(postAdminApiInfraCodegenImport({ tableNames: [selectedTable.value] }));
    ElMessage.success('表配置已导入并持久化');
    await loadTables();
    await previewTable(selectedTable.value);
  } finally {
    mutating.value = false;
  }
}

async function openConfigDrawer(tableId: number) {
  configOpen.value = true;
  configLoading.value = true;
  try {
    const detail = await unwrapApi(getAdminApiInfraCodegenDetail({ id: tableId }));
    editTable.value = {
      id: detail.table.id,
      tableComment: detail.table.tableComment,
      moduleName: detail.table.moduleName,
      businessName: detail.table.businessName,
      className: detail.table.className,
      author: detail.table.author,
      templateType: detail.table.templateType === 'tree' ? 'tree' : 'crud',
      isTenantScoped: detail.table.isTenantScoped,
      remark: detail.table.remark,
    };
    editColumns.value = detail.columns.map((c) => ({
      id: c.id,
      columnName: c.columnName,
      columnComment: c.columnComment,
      tsType: (c.tsType === 'number' || c.tsType === 'boolean' ? c.tsType : 'string'),
      nullable: c.nullable,
      htmlType: (HTML_TYPES.includes(c.htmlType as (typeof HTML_TYPES)[number]) ? c.htmlType : 'input') as (typeof HTML_TYPES)[number],
      dictType: c.dictType,
      listOperation: c.listOperation,
      listOperationCondition: (c.listOperationCondition === 'LIKE' || c.listOperationCondition === '>=' || c.listOperationCondition === '<=' ? c.listOperationCondition : '='),
      listOperationResult: c.listOperationResult,
      createOperation: c.createOperation,
      updateOperation: c.updateOperation,
    }));
  } finally {
    configLoading.value = false;
  }
}

async function handleSaveConfig() {
  if (!editTable.value) return;
  savingConfig.value = true;
  try {
    await unwrapApi(
      putAdminApiInfraCodegenUpdate({
        table: editTable.value,
        columns: editColumns.value.map(({ columnName: _cn, ...col }) => col),
      })
    );
    ElMessage.success('字段与模板配置已保存');
    configOpen.value = false;
    await previewTable(selectedTable.value);
  } finally {
    savingConfig.value = false;
  }
}

async function handleSync(tableId: number) {
  mutating.value = true;
  try {
    await unwrapApi(postAdminApiInfraCodegenSync({ id: tableId }));
    ElMessage.success('已同步数据库最新列结构');
    await loadTables();
    await previewTable(selectedTable.value);
  } finally {
    mutating.value = false;
  }
}

async function handleDeleteConfig(tableId: number) {
  mutating.value = true;
  try {
    await unwrapApi(deleteAdminApiInfraCodegenDelete({ id: tableId }));
    ElMessage.success('配置已删除');
    await loadTables();
    await previewTable(selectedTable.value);
  } finally {
    mutating.value = false;
  }
}

async function handleDownloadZip() {
  if (!preview.value) return;
  const params = preview.value.tableId
    ? { tableId: preview.value.tableId }
    : { tableName: preview.value.tableName };
  await downloadBlob('/infra/codegen/download', params, `${preview.value.tableName}-codegen.zip`);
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
