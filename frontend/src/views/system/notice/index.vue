<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <el-input v-model="query.title" placeholder="公告标题" clearable style="width: 200px" @keyup.enter="handleSearch" />
      <div style="width: 130px">
        <DictSelect v-model="query.type" type="sys_notice_type" placeholder="类型" />
      </div>
      <el-button type="primary" @click="handleSearch">查询</el-button>
      <el-button @click="handleReset">重置</el-button>
    </div>

    <TableToolbar @refresh="fetchList">
      <el-button v-hasPermi="'system:notice:create'" type="primary" @click="openCreate">新增公告</el-button>
    </TableToolbar>

    <el-table v-loading="loading" :data="list" border stripe>
      <el-table-column prop="id" label="ID" width="75" />
      <el-table-column prop="title" label="标题" min-width="200" />
      <el-table-column label="类型" width="90">
        <template #default="{ row }">
          <DictTag type="sys_notice_type" :value="row.type" />
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <DictTag type="sys_common_status" :value="row.status" />
        </template>
      </el-table-column>
      <el-table-column prop="creator" label="发布人" width="110" />
      <el-table-column label="创建时间" width="170">
        <template #default="{ row }">{{ row.createTime.replace('T', ' ').slice(0, 19) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="220" fixed="right">
        <template #default="{ row }">
          <el-button v-hasPermi="'system:notice:update'" type="success" link @click="pushNotice(row.id)">推送站内信</el-button>
          <el-button v-hasPermi="'system:notice:update'" type="primary" link @click="openEdit(row)">编辑</el-button>
          <el-popconfirm title="确认删除？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button v-hasPermi="'system:notice:delete'" type="danger" link>删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <ProPagination v-model:page="query.pageNo" v-model:limit="query.pageSize" :total="total" @change="fetchList" />

    <el-dialog v-model="dialogOpen" :title="form.id ? '编辑公告' : '新增公告'" width="540px" @closed="resetForm">
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="80px">
        <el-form-item label="标题" prop="title">
          <el-input v-model="form.title" />
        </el-form-item>
        <el-form-item label="类型">
          <DictSelect v-model="form.type" type="sys_notice_type" :clearable="false" />
        </el-form-item>
        <el-form-item label="内容" prop="content">
          <el-input v-model="form.content" type="textarea" :rows="5" />
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="form.status">
            <el-radio :value="0">正常</el-radio>
            <el-radio :value="1">停用</el-radio>
          </el-radio-group>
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
  deleteAdminApiSystemNoticeDelete,
  getAdminApiSystemNoticePage,
  postAdminApiSystemNoticeCreate,
  postAdminApiSystemNoticePush,
  putAdminApiSystemNoticeUpdate,
  unwrapApi,
} from '@/api';
import DictSelect from '@/components/DictSelect.vue';
import DictTag from '@/components/DictTag.vue';
import ProPagination from '@/components/ProPagination.vue';
import TableToolbar from '@/components/TableToolbar.vue';
import { useTable } from '@/hooks/useTable';

defineOptions({ name: 'SystemNotice' });

interface NoticeRow {
  id: number;
  title: string;
  type: number;
  content: string;
  status: number;
  creator: string;
  createTime: string;
}

const dialogOpen = ref(false);
const submitting = ref(false);
const formRef = ref<FormInstance>();

const { loading, list, total, query, fetchList, handleSearch, handleReset, afterDelete } = useTable<
  NoticeRow,
  { title: string; type: number | undefined }
>(
  (params, signal) =>
    unwrapApi(
      getAdminApiSystemNoticePage(
        {
          pageNo: params.pageNo,
          pageSize: params.pageSize,
          title: params.title || undefined,
          type: params.type,
        },
        { signal }
      )
    ),
  { title: '', type: undefined }
);

const initialForm = () => ({ id: 0, title: '', type: 1 as number | undefined, content: '', status: 0 });
const form = reactive(initialForm());
const formRules: FormRules = {
  title: [{ required: true, message: '请输入公告标题', trigger: 'blur' }],
  content: [{ required: true, message: '请输入公告内容', trigger: 'blur' }],
};

function resetForm() {
  Object.assign(form, initialForm());
  formRef.value?.clearValidate();
}

function openCreate() {
  resetForm();
  dialogOpen.value = true;
}

function openEdit(row: NoticeRow) {
  resetForm();
  Object.assign(form, { id: row.id, title: row.title, type: row.type, content: row.content, status: row.status });
  dialogOpen.value = true;
}

async function handleSubmit() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  submitting.value = true;
  try {
    const payload = { ...form, type: form.type ?? 1 };
    if (form.id) {
      await unwrapApi(putAdminApiSystemNoticeUpdate(payload));
      ElMessage.success('公告已更新');
    } else {
      const { id: _i, ...body } = payload;
      await unwrapApi(postAdminApiSystemNoticeCreate(body));
      ElMessage.success('公告已创建');
    }
    dialogOpen.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function pushNotice(id: number) {
  const res = await unwrapApi(postAdminApiSystemNoticePush({ id }));
  ElMessage.success(`已向 ${res.pushedCount} 位租户成员推送站内通知`);
}

async function handleDelete(id: number) {
  await unwrapApi(deleteAdminApiSystemNoticeDelete({ id }));
  ElMessage.success('删除成功');
  afterDelete();
}

onMounted(() => {
  void fetchList();
});
</script>
