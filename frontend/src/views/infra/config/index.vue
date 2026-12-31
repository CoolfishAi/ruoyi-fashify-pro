<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <div v-show="showSearch" class="flex flex-wrap items-center gap-2 mb-4">
      <el-input v-model="query.name" placeholder="参数名称" clearable style="width: 170px" @keyup.enter="handleSearch" />
      <el-input v-model="query.key" placeholder="参数键名" clearable style="width: 190px" @keyup.enter="handleSearch" />
      <el-input v-model="query.category" placeholder="分类" clearable style="width: 130px" @keyup.enter="handleSearch" />
      <el-button type="primary" @click="handleSearch">查询</el-button>
      <el-button @click="handleReset">重置</el-button>
    </div>

    <TableToolbar v-model:show-search="showSearch" show-search-toggle @refresh="fetchList">
      <el-button v-hasPermi="'infra:config:create'" type="primary" @click="openCreate">新增参数</el-button>
    </TableToolbar>

    <el-table v-loading="loading" :data="list" border stripe>
      <el-table-column prop="id" label="ID" width="75" />
      <el-table-column prop="category" label="分类" width="110" />
      <el-table-column prop="name" label="参数名称" width="180" />
      <el-table-column prop="key" label="参数键名" width="220" show-overflow-tooltip />
      <el-table-column prop="value" label="参数值" show-overflow-tooltip />
      <el-table-column label="前端可见" width="95">
        <template #default="{ row }">
          <el-tag size="small" :type="row.visible ? 'success' : 'info'">{{ row.visible ? '可见' : '隐藏' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="140" fixed="right">
        <template #default="{ row }">
          <el-button v-hasPermi="'infra:config:update'" type="primary" link @click="openEdit(row)">编辑</el-button>
          <el-popconfirm title="确认删除该参数？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button v-hasPermi="'infra:config:delete'" type="danger" link>删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <ProPagination v-model:page="query.pageNo" v-model:limit="query.pageSize" :total="total" @change="fetchList" />

    <el-dialog v-model="dialogOpen" :title="form.id ? '编辑参数配置' : '新增参数配置'" width="480px" @closed="resetForm">
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="85px">
        <el-form-item label="分类" prop="category">
          <el-input v-model="form.category" />
        </el-form-item>
        <el-form-item label="参数名称" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="参数键名" prop="key">
          <el-input v-model="form.key" :disabled="Boolean(form.id)" />
        </el-form-item>
        <el-form-item label="参数值" prop="value">
          <el-input v-model="form.value" :placeholder="editingHidden ? '留空则保留原隐藏值' : ''" />
        </el-form-item>
        <el-form-item label="前端可见">
          <el-switch v-model="form.visible" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.remark" type="textarea" :rows="2" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import {
  deleteAdminApiInfraConfigDelete,
  getAdminApiInfraConfigPage,
  postAdminApiInfraConfigCreate,
  putAdminApiInfraConfigUpdate,
  unwrapApi,
} from '@/api';
import ProPagination from '@/components/ProPagination.vue';
import TableToolbar from '@/components/TableToolbar.vue';
import { useTable } from '@/hooks/useTable';

defineOptions({ name: 'InfraConfig' });

interface ConfigRow {
  id: number;
  category: string;
  name: string;
  key: string;
  value: string;
  visible: boolean;
  remark: string;
}

const showSearch = ref(true);
const dialogOpen = ref(false);
const submitting = ref(false);
const editingHidden = ref(false);
const formRef = ref<FormInstance>();

const { loading, list, total, query, fetchList, handleSearch, handleReset, afterDelete } = useTable<
  ConfigRow,
  { name: string; key: string; category: string }
>(
  (params, signal) =>
    unwrapApi(
      getAdminApiInfraConfigPage(
        {
          pageNo: params.pageNo,
          pageSize: params.pageSize,
          name: params.name || undefined,
          key: params.key || undefined,
          category: params.category || undefined,
        },
        { signal }
      )
    ),
  { name: '', key: '', category: '' }
);

const initialForm = () => ({ id: 0, category: 'system', name: '', key: '', value: '', visible: true, remark: '' });
const form = reactive(initialForm());
const formRules: FormRules = {
  category: [{ required: true, message: '请输入分类', trigger: 'blur' }],
  name: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  key: [{ required: true, message: '请输入键名', trigger: 'blur' }],
  value: [
    {
      validator: (_rule, val, cb) => {
        if (editingHidden.value && !form.visible && !String(val || '').trim()) {
          cb();
          return;
        }
        if (!String(val || '').trim()) cb(new Error('请输入值'));
        else cb();
      },
      trigger: 'blur',
    },
  ],
};

function resetForm() {
  Object.assign(form, initialForm());
  editingHidden.value = false;
  formRef.value?.clearValidate();
}

function openCreate() {
  resetForm();
  dialogOpen.value = true;
}

function openEdit(row: ConfigRow) {
  resetForm();
  editingHidden.value = !row.visible;
  Object.assign(form, {
    ...row,
    value: row.visible ? row.value : '',
  });
  dialogOpen.value = true;
}

async function handleSubmit() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  submitting.value = true;
  try {
    if (form.id) {
      const nextValue = !editingHidden.value || form.visible || form.value.trim() ? form.value : undefined;
      await unwrapApi(
        putAdminApiInfraConfigUpdate({
          id: form.id,
          category: form.category,
          name: form.name,
          ...(nextValue !== undefined ? { value: nextValue } : {}),
          visible: form.visible,
          remark: form.remark,
        })
      );
      ElMessage.success('配置已更新');
    } else {
      const { id: _i, ...payload } = form;
      await unwrapApi(postAdminApiInfraConfigCreate(payload));
      ElMessage.success('配置已创建');
    }
    dialogOpen.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await unwrapApi(deleteAdminApiInfraConfigDelete({ id }));
  ElMessage.success('删除成功');
  afterDelete();
}

onMounted(() => {
  void fetchList();
});
</script>
