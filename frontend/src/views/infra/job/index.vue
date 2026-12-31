<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <el-input v-model="query.name" placeholder="任务名称" clearable style="width: 200px" @keyup.enter="handleSearch" />
      <div style="width: 130px">
        <DictSelect v-model="query.status" type="infra_job_status" placeholder="状态" />
      </div>
      <el-button type="primary" @click="handleSearch">查询</el-button>
      <el-button @click="handleReset">重置</el-button>
    </div>

    <TableToolbar @refresh="fetchList">
      <el-button v-hasPermi="'infra:job:create'" type="primary" @click="openCreate">新增任务</el-button>
    </TableToolbar>

    <el-table v-loading="loading" :data="list" border stripe>
      <el-table-column prop="id" label="ID" width="70" />
      <el-table-column prop="name" label="任务名称" width="160" />
      <el-table-column prop="handlerName" label="处理器" width="150" />
      <el-table-column prop="cronExpression" label="Cron 表达式" width="160" />
      <el-table-column label="运行状态" width="110">
        <template #default="{ row }">
          <el-switch
            :model-value="row.status === 0"
            active-text="启"
            inactive-text="停"
            inline-prompt
            :disabled="!permissionStore.hasPermission('infra:job:update')"
            @change="(val: string | number | boolean) => toggleStatus(row, Boolean(val))"
          />
        </template>
      </el-table-column>
      <el-table-column prop="remark" label="说明" show-overflow-tooltip />
      <el-table-column label="操作" width="240" fixed="right">
        <template #default="{ row }">
          <el-button v-hasPermi="'infra:job:trigger'" type="success" link @click="triggerOnce(row)">执行一次</el-button>
          <el-button type="info" link @click="openLogs(row)">执行日志</el-button>
          <el-button v-hasPermi="'infra:job:update'" type="primary" link @click="openEdit(row)">编辑</el-button>
          <el-popconfirm title="确认删除该任务？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button v-hasPermi="'infra:job:delete'" type="danger" link>删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <ProPagination v-model:page="query.pageNo" v-model:limit="query.pageSize" :total="total" @change="fetchList" />

    <!-- Job Form Dialog -->
    <el-dialog v-model="dialogOpen" :title="form.id ? '编辑定时任务' : '新增定时任务'" width="500px" @closed="resetForm">
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="95px">
        <el-form-item label="任务名称" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="处理器" prop="handlerName">
          <el-select v-model="form.handlerName" class="w-full">
            <el-option v-for="h in handlers" :key="h.name" :label="`${h.label} (${h.name})`" :value="h.name" />
          </el-select>
        </el-form-item>
        <el-form-item label="Cron 表达式" prop="cronExpression">
          <el-input v-model="form.cronExpression" placeholder="如 0 */10 * * * *" />
        </el-form-item>
        <el-form-item label="参数 JSON">
          <el-input v-model="form.handlerParam" placeholder='如 {"retentionDays":30}' />
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="form.status">
            <el-radio :value="0">运行中</el-radio>
            <el-radio :value="1">已暂停</el-radio>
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

    <!-- Job Log Drawer -->
    <el-drawer v-model="logDrawerOpen" :title="`执行日志 · ${activeJob?.name}`" size="680px">
      <el-table v-loading="logLoading" :data="logList" border stripe size="small">
        <el-table-column prop="id" label="ID" width="65" />
        <el-table-column label="状态" width="80">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 0 ? 'success' : 'danger'">{{ row.status === 0 ? '成功' : '失败' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="耗时" width="80">
          <template #default="{ row }">{{ row.duration }}ms</template>
        </el-table-column>
        <el-table-column prop="result" label="执行输出" show-overflow-tooltip />
        <el-table-column label="开始时间" width="165">
          <template #default="{ row }">{{ row.beginTime.replace('T', ' ').slice(0, 19) }}</template>
        </el-table-column>
      </el-table>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import {
  deleteAdminApiInfraJobDelete,
  getAdminApiInfraJobHandlers,
  getAdminApiInfraJobLogPage,
  getAdminApiInfraJobPage,
  postAdminApiInfraJobCreate,
  postAdminApiInfraJobTrigger,
  putAdminApiInfraJobUpdate,
  putAdminApiInfraJobUpdateStatus,
  unwrapApi,
} from '@/api';
import DictSelect from '@/components/DictSelect.vue';
import ProPagination from '@/components/ProPagination.vue';
import TableToolbar from '@/components/TableToolbar.vue';
import { useTable } from '@/hooks/useTable';
import { usePermissionStore } from '@/store/modules/permission';

defineOptions({ name: 'InfraJob' });

interface JobRow {
  id: number;
  name: string;
  handlerName: string;
  handlerParam: string;
  cronExpression: string;
  status: number;
  remark: string;
}

interface JobLogRow {
  id: number;
  status: number;
  duration: number;
  result: string;
  beginTime: string;
}

const permissionStore = usePermissionStore();
const dialogOpen = ref(false);
const submitting = ref(false);
const formRef = ref<FormInstance>();
const handlers = ref<Array<{ name: string; label: string }>>([]);

const { loading, list, total, query, fetchList, handleSearch, handleReset, afterDelete } = useTable<
  JobRow,
  { name: string; status: number | undefined }
>(
  (params, signal) =>
    unwrapApi(
      getAdminApiInfraJobPage(
        {
          pageNo: params.pageNo,
          pageSize: params.pageSize,
          name: params.name || undefined,
          status: params.status,
        },
        { signal }
      )
    ),
  { name: '', status: undefined }
);

const initialForm = () => ({ id: 0, name: '', handlerName: 'demoHeartbeat', handlerParam: '', cronExpression: '0 */30 * * * *', status: 1, remark: '' });
const form = reactive(initialForm());
const formRules: FormRules = {
  name: [{ required: true, message: '请输入任务名称', trigger: 'blur' }],
  handlerName: [{ required: true, message: '请选择处理器', trigger: 'change' }],
  cronExpression: [{ required: true, message: '请输入 Cron 表达式', trigger: 'blur' }],
};

function resetForm() {
  Object.assign(form, initialForm());
  formRef.value?.clearValidate();
}

function openCreate() {
  resetForm();
  dialogOpen.value = true;
}

function openEdit(row: JobRow) {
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
      await unwrapApi(putAdminApiInfraJobUpdate(form));
      ElMessage.success('任务已更新');
    } else {
      const { id: _i, ...payload } = form;
      await unwrapApi(postAdminApiInfraJobCreate(payload));
      ElMessage.success('任务已创建');
    }
    dialogOpen.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function toggleStatus(row: JobRow, enabled: boolean) {
  const nextStatus = enabled ? 0 : 1;
  await unwrapApi(putAdminApiInfraJobUpdateStatus({ id: row.id, status: nextStatus }));
  row.status = nextStatus;
  ElMessage.success(enabled ? '任务已启动' : '任务已暂停');
}

async function triggerOnce(row: JobRow) {
  const res = await unwrapApi(postAdminApiInfraJobTrigger({ id: row.id }));
  if (res.status !== 0) {
    ElMessage.error(`执行失败 (${res.duration}ms): ${res.result}`);
  } else {
    ElMessage.success(`执行完成 (${res.duration}ms): ${res.result}`);
  }
}

async function handleDelete(id: number) {
  await unwrapApi(deleteAdminApiInfraJobDelete({ id }));
  ElMessage.success('删除成功');
  afterDelete();
}

const logDrawerOpen = ref(false);
const logLoading = ref(false);
const activeJob = ref<JobRow | null>(null);
const logList = ref<JobLogRow[]>([]);

async function openLogs(row: JobRow) {
  activeJob.value = row;
  logDrawerOpen.value = true;
  logLoading.value = true;
  try {
    const res = await unwrapApi(getAdminApiInfraJobLogPage({ jobId: row.id, pageNo: 1, pageSize: 30 }));
    logList.value = res.list;
  } finally {
    logLoading.value = false;
  }
}

onMounted(async () => {
  handlers.value = await unwrapApi(getAdminApiInfraJobHandlers()).catch(() => []);
  await fetchList();
});
</script>
