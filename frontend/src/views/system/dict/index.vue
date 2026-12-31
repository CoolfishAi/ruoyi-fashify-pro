<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <div v-show="showSearch" class="flex flex-wrap items-center gap-2 mb-4">
      <el-input v-model="query.name" placeholder="字典名称" clearable style="width: 180px" @keyup.enter="handleSearch" />
      <el-input v-model="query.type" placeholder="字典类型" clearable style="width: 180px" @keyup.enter="handleSearch" />
      <el-button type="primary" @click="handleSearch">查询</el-button>
      <el-button @click="handleReset">重置</el-button>
    </div>

    <TableToolbar v-model:show-search="showSearch" show-search-toggle @refresh="fetchList">
      <el-button v-hasPermi="'system:dict:create'" type="primary" @click="openTypeCreate">新增字典类型</el-button>
      <el-button v-hasPermi="'system:dict:update'" @click="handleRefreshCache">刷新字典缓存</el-button>
    </TableToolbar>

    <el-table v-loading="loading" :data="list" border stripe>
      <el-table-column prop="id" label="ID" width="75" />
      <el-table-column prop="name" label="字典名称" width="160" />
      <el-table-column prop="type" label="字典类型" width="200">
        <template #default="{ row }">
          <el-button type="primary" link @click="openDataDrawer(row)">{{ row.type }}</el-button>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <DictTag type="sys_common_status" :value="row.status" />
        </template>
      </el-table-column>
      <el-table-column prop="remark" label="备注" show-overflow-tooltip />
      <el-table-column label="操作" width="200" fixed="right">
        <template #default="{ row }">
          <el-button type="success" link @click="openDataDrawer(row)">字典数据</el-button>
          <el-button v-hasPermi="'system:dict:update'" type="primary" link @click="openTypeEdit(row)">编辑</el-button>
          <el-popconfirm title="确认删除该字典类型？" @confirm="handleDeleteType(row.id)">
            <template #reference>
              <el-button v-hasPermi="'system:dict:delete'" type="danger" link>删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <ProPagination v-model:page="query.pageNo" v-model:limit="query.pageSize" :total="total" @change="fetchList" />

    <!-- Dict Type Dialog -->
    <el-dialog v-model="typeDialogOpen" :title="typeForm.id ? '编辑字典类型' : '新增字典类型'" width="460px" @closed="resetTypeForm">
      <el-form ref="typeFormRef" :model="typeForm" :rules="typeRules" label-width="85px">
        <el-form-item label="字典名称" prop="name">
          <el-input v-model="typeForm.name" />
        </el-form-item>
        <el-form-item label="字典类型" prop="type">
          <el-input v-model="typeForm.type" :disabled="Boolean(typeForm.id)" placeholder="如 sys_common_status" />
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="typeForm.status">
            <el-radio :value="0">正常</el-radio>
            <el-radio :value="1">停用</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="typeForm.remark" type="textarea" :rows="2" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="typeDialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitType">保存</el-button>
      </template>
    </el-dialog>

    <!-- Dict Data Drawer -->
    <el-drawer v-model="dataDrawerOpen" :title="`字典项管理 · ${activeDictType?.name} (${activeDictType?.type})`" size="680px">
      <div class="mb-4 flex items-center justify-between">
        <el-button v-hasPermi="'system:dict:create'" type="primary" size="small" @click="openDataCreate">新增字典项</el-button>
        <el-button size="small" @click="fetchDictData">刷新</el-button>
      </div>
      <el-table v-loading="dataLoading" :data="dataList" border stripe size="small">
        <el-table-column prop="label" label="标签" width="120" />
        <el-table-column prop="value" label="键值" width="100" />
        <el-table-column label="样式" width="90">
          <template #default="{ row }">
            <el-tag :type="(row.colorType || 'info') as 'info'" size="small">{{ row.colorType || 'default' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="sort" label="排序" width="65" />
        <el-table-column label="状态" width="80">
          <template #default="{ row }">
            <el-tag :type="row.status === 0 ? 'success' : 'danger'" size="small">{{ row.status === 0 ? '正常' : '停用' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="120">
          <template #default="{ row }">
            <el-button v-hasPermi="'system:dict:update'" type="primary" link @click="openDataEdit(row)">编辑</el-button>
            <el-popconfirm title="确认删除？" @confirm="handleDeleteData(row.id)">
              <template #reference>
                <el-button v-hasPermi="'system:dict:delete'" type="danger" link>删除</el-button>
              </template>
            </el-popconfirm>
          </template>
        </el-table-column>
      </el-table>
    </el-drawer>

    <!-- Dict Data Dialog -->
    <el-dialog v-model="dataDialogOpen" :title="dataForm.id ? '编辑字典项' : '新增字典项'" width="440px" @closed="resetDataForm">
      <el-form ref="dataFormRef" :model="dataForm" :rules="dataRules" label-width="80px">
        <el-form-item label="标签" prop="label">
          <el-input v-model="dataForm.label" />
        </el-form-item>
        <el-form-item label="键值" prop="value">
          <el-input v-model="dataForm.value" />
        </el-form-item>
        <el-form-item label="标签颜色">
          <el-select v-model="dataForm.colorType" class="w-full" clearable>
            <el-option label="主色 (primary)" value="primary" />
            <el-option label="成功 (success)" value="success" />
            <el-option label="信息 (info)" value="info" />
            <el-option label="警告 (warning)" value="warning" />
            <el-option label="危险 (danger)" value="danger" />
          </el-select>
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number v-model="dataForm.sort" :min="0" />
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="dataForm.status">
            <el-radio :value="0">正常</el-radio>
            <el-radio :value="1">停用</el-radio>
          </el-radio-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dataDialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitData">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import {
  deleteAdminApiSystemDictDataDelete,
  deleteAdminApiSystemDictTypeDelete,
  getAdminApiSystemDictDataPage,
  getAdminApiSystemDictTypePage,
  postAdminApiSystemDictDataCreate,
  postAdminApiSystemDictRefreshCache,
  postAdminApiSystemDictTypeCreate,
  putAdminApiSystemDictDataUpdate,
  putAdminApiSystemDictTypeUpdate,
  unwrapApi,
} from '@/api';
import DictTag from '@/components/DictTag.vue';
import ProPagination from '@/components/ProPagination.vue';
import TableToolbar from '@/components/TableToolbar.vue';
import { useTable } from '@/hooks/useTable';
import { useDictStore } from '@/store/modules/dict';

defineOptions({ name: 'SystemDict' });

interface DictTypeRow {
  id: number;
  name: string;
  type: string;
  status: number;
  remark: string;
}

interface DictDataRow {
  id: number;
  dictType: string;
  label: string;
  value: string;
  colorType: string;
  cssClass: string;
  sort: number;
  status: number;
  remark: string;
}

const dictStore = useDictStore();
const showSearch = ref(true);
const submitting = ref(false);
const typeDialogOpen = ref(false);
const typeFormRef = ref<FormInstance>();

const { loading, list, total, query, fetchList, handleSearch, handleReset, afterDelete } = useTable<
  DictTypeRow,
  { name: string; type: string }
>(
  (params, signal) =>
    unwrapApi(
      getAdminApiSystemDictTypePage(
        {
          pageNo: params.pageNo,
          pageSize: params.pageSize,
          name: params.name || undefined,
          type: params.type || undefined,
        },
        { signal }
      )
    ),
  { name: '', type: '' }
);

const initialTypeForm = () => ({ id: 0, name: '', type: '', status: 0, remark: '' });
const typeForm = reactive(initialTypeForm());
const typeRules: FormRules = {
  name: [{ required: true, message: '请输入字典名称', trigger: 'blur' }],
  type: [{ required: true, message: '请输入字典类型', trigger: 'blur' }],
};

function resetTypeForm() {
  Object.assign(typeForm, initialTypeForm());
  typeFormRef.value?.clearValidate();
}

function openTypeCreate() {
  resetTypeForm();
  typeDialogOpen.value = true;
}

function openTypeEdit(row: DictTypeRow) {
  resetTypeForm();
  Object.assign(typeForm, row);
  typeDialogOpen.value = true;
}

async function submitType() {
  const valid = await typeFormRef.value?.validate().catch(() => false);
  if (!valid) return;
  submitting.value = true;
  try {
    if (typeForm.id) {
      await unwrapApi(
        putAdminApiSystemDictTypeUpdate({
          id: typeForm.id,
          name: typeForm.name,
          status: typeForm.status,
          remark: typeForm.remark,
        })
      );
      ElMessage.success('字典类型已更新');
    } else {
      const { id: _i, ...payload } = typeForm;
      await unwrapApi(postAdminApiSystemDictTypeCreate(payload));
      ElMessage.success('字典类型已创建');
    }
    typeDialogOpen.value = false;
    dictStore.invalidate();
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDeleteType(id: number) {
  await unwrapApi(deleteAdminApiSystemDictTypeDelete({ id }));
  ElMessage.success('删除成功');
  dictStore.invalidate();
  afterDelete();
}

async function handleRefreshCache() {
  await unwrapApi(postAdminApiSystemDictRefreshCache());
  dictStore.invalidate();
  ElMessage.success('字典缓存已刷新');
}

// Dict data drawer
const dataDrawerOpen = ref(false);
const dataLoading = ref(false);
const dataDialogOpen = ref(false);
const activeDictType = ref<DictTypeRow | null>(null);
const dataList = ref<DictDataRow[]>([]);
const dataFormRef = ref<FormInstance>();

const initialDataForm = () => ({ id: 0, label: '', value: '', colorType: '', cssClass: '', sort: 0, status: 0, remark: '' });
const dataForm = reactive(initialDataForm());
const dataRules: FormRules = {
  label: [{ required: true, message: '请输入标签', trigger: 'blur' }],
  value: [{ required: true, message: '请输入键值', trigger: 'blur' }],
};

async function fetchDictData() {
  if (!activeDictType.value) return;
  dataLoading.value = true;
  try {
    const res = await unwrapApi(
      getAdminApiSystemDictDataPage({
        dictType: activeDictType.value.type,
        pageNo: 1,
        pageSize: 100,
      })
    );
    dataList.value = res.list;
  } finally {
    dataLoading.value = false;
  }
}

function openDataDrawer(row: DictTypeRow) {
  activeDictType.value = row;
  dataDrawerOpen.value = true;
  void fetchDictData();
}

function resetDataForm() {
  Object.assign(dataForm, initialDataForm());
  dataFormRef.value?.clearValidate();
}

function openDataCreate() {
  resetDataForm();
  dataDialogOpen.value = true;
}

function openDataEdit(row: DictDataRow) {
  resetDataForm();
  Object.assign(dataForm, {
    id: row.id,
    label: row.label,
    value: row.value,
    colorType: row.colorType,
    cssClass: row.cssClass,
    sort: row.sort,
    status: row.status,
    remark: row.remark,
  });
  dataDialogOpen.value = true;
}

async function submitData() {
  const valid = await dataFormRef.value?.validate().catch(() => false);
  if (!valid || !activeDictType.value) return;
  submitting.value = true;
  try {
    if (dataForm.id) {
      await unwrapApi(putAdminApiSystemDictDataUpdate(dataForm));
      ElMessage.success('字典项已更新');
    } else {
      const { id: _i, ...payload } = dataForm;
      await unwrapApi(postAdminApiSystemDictDataCreate({ ...payload, dictType: activeDictType.value.type }));
      ElMessage.success('字典项已创建');
    }
    dataDialogOpen.value = false;
    dictStore.invalidate(activeDictType.value.type);
    await fetchDictData();
  } finally {
    submitting.value = false;
  }
}

async function handleDeleteData(id: number) {
  await unwrapApi(deleteAdminApiSystemDictDataDelete({ id }));
  ElMessage.success('删除成功');
  if (activeDictType.value) dictStore.invalidate(activeDictType.value.type);
  await fetchDictData();
}

onMounted(() => {
  void fetchList();
});
</script>
