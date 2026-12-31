<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <div v-show="showSearch" class="flex flex-wrap items-center gap-2 mb-4">
      <el-input v-model="query.name" placeholder="岗位名称" clearable style="width: 180px" @keyup.enter="handleSearch" />
      <el-input v-model="query.code" placeholder="岗位编码" clearable style="width: 180px" @keyup.enter="handleSearch" />
      <div style="width: 130px">
        <DictSelect v-model="query.status" type="sys_common_status" placeholder="状态" />
      </div>
      <el-button type="primary" @click="handleSearch">查询</el-button>
      <el-button @click="handleReset">重置</el-button>
    </div>

    <TableToolbar v-model:show-search="showSearch" show-search-toggle @refresh="fetchList">
      <el-button v-hasPermi="'system:post:create'" type="primary" @click="openCreate">新增岗位</el-button>
    </TableToolbar>

    <el-table v-loading="loading" :data="list" border stripe>
      <el-table-column prop="id" label="ID" width="75" />
      <el-table-column prop="code" label="岗位编码" width="160" />
      <el-table-column prop="name" label="岗位名称" width="160" />
      <el-table-column prop="sort" label="排序" width="80" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <DictTag type="sys_common_status" :value="row.status" />
        </template>
      </el-table-column>
      <el-table-column prop="remark" label="备注" show-overflow-tooltip />
      <el-table-column label="操作" width="140" fixed="right">
        <template #default="{ row }">
          <el-button v-hasPermi="'system:post:update'" type="primary" link @click="openEdit(row)">编辑</el-button>
          <el-popconfirm title="确认删除该岗位？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button v-hasPermi="'system:post:delete'" type="danger" link>删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <ProPagination v-model:page="query.pageNo" v-model:limit="query.pageSize" :total="total" @change="fetchList" />

    <el-dialog v-model="dialogOpen" :title="form.id ? '编辑岗位' : '新增岗位'" width="460px" @closed="resetForm">
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="85px">
        <el-form-item label="岗位编码" prop="code">
          <el-input v-model="form.code" />
        </el-form-item>
        <el-form-item label="岗位名称" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number v-model="form.sort" :min="0" />
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="form.status">
            <el-radio :value="0">正常</el-radio>
            <el-radio :value="1">停用</el-radio>
          </el-radio-group>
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
  deleteAdminApiSystemPostDelete,
  getAdminApiSystemPostPage,
  postAdminApiSystemPostCreate,
  putAdminApiSystemPostUpdate,
  unwrapApi,
} from '@/api';
import DictSelect from '@/components/DictSelect.vue';
import DictTag from '@/components/DictTag.vue';
import ProPagination from '@/components/ProPagination.vue';
import TableToolbar from '@/components/TableToolbar.vue';
import { useTable } from '@/hooks/useTable';

defineOptions({ name: 'SystemPost' });

interface PostRow {
  id: number;
  code: string;
  name: string;
  sort: number;
  status: number;
  remark: string;
}

const showSearch = ref(true);
const dialogOpen = ref(false);
const submitting = ref(false);
const formRef = ref<FormInstance>();

const { loading, list, total, query, fetchList, handleSearch, handleReset, afterDelete } = useTable<
  PostRow,
  { name: string; code: string; status: number | undefined }
>(
  (params, signal) =>
    unwrapApi(
      getAdminApiSystemPostPage(
        {
          pageNo: params.pageNo,
          pageSize: params.pageSize,
          name: params.name || undefined,
          code: params.code || undefined,
          status: params.status,
        },
        { signal }
      )
    ),
  { name: '', code: '', status: undefined }
);

const initialForm = () => ({ id: 0, code: '', name: '', sort: 0, status: 0, remark: '' });
const form = reactive(initialForm());
const formRules: FormRules = {
  code: [{ required: true, message: '请输入岗位编码', trigger: 'blur' }],
  name: [{ required: true, message: '请输入岗位名称', trigger: 'blur' }],
};

function resetForm() {
  Object.assign(form, initialForm());
  formRef.value?.clearValidate();
}

function openCreate() {
  resetForm();
  dialogOpen.value = true;
}

function openEdit(row: PostRow) {
  resetForm();
  Object.assign(form, row);
  dialogOpen.value = true;
}

async function handleSubmit() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  submitting.value = true;
  try {
    if (form.id) {
      await unwrapApi(putAdminApiSystemPostUpdate(form));
      ElMessage.success('岗位已更新');
    } else {
      const { id: _i, ...payload } = form;
      await unwrapApi(postAdminApiSystemPostCreate(payload));
      ElMessage.success('岗位已创建');
    }
    dialogOpen.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await unwrapApi(deleteAdminApiSystemPostDelete({ id }));
  ElMessage.success('删除成功');
  afterDelete();
}

onMounted(() => {
  void fetchList();
});
</script>
