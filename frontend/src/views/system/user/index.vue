<template>
  <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
    <!-- Left Dept Tree Pane -->
    <div class="lg:col-span-3 bg-white dark:bg-slate-900 rounded-xl p-4 shadow-sm border border-slate-200/70 dark:border-slate-800">
      <div class="flex items-center justify-between mb-3">
        <span class="font-semibold text-sm">组织部门</span>
        <el-button v-if="query.deptId" link type="primary" size="small" @click="clearDeptFilter">全部</el-button>
      </div>
      <el-input v-model="deptKeyword" placeholder="筛选部门" clearable size="small" class="mb-3" />
      <el-tree
        ref="deptTreeRef"
        :data="deptTree"
        :props="{ label: 'name', children: 'children' }"
        node-key="id"
        default-expand-all
        highlight-current
        :filter-node-method="filterDeptNode"
        @node-click="onDeptClick"
      />
    </div>

    <!-- Right User Table Pane -->
    <div class="lg:col-span-9 bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
      <div v-show="showSearch" class="flex flex-wrap items-center gap-2 mb-4">
        <el-input v-model="query.username" placeholder="用户名" clearable style="width: 170px" @keyup.enter="handleSearch" />
        <el-input v-model="query.mobile" placeholder="手机号" clearable style="width: 170px" @keyup.enter="handleSearch" />
        <div style="width: 130px">
          <DictSelect v-model="query.status" type="sys_common_status" placeholder="状态" />
        </div>
        <el-button type="primary" @click="handleSearch">查询</el-button>
        <el-button @click="resetAll">重置</el-button>
      </div>

      <TableToolbar v-model:show-search="showSearch" show-search-toggle :columns="columns" @refresh="fetchList">
        <el-button v-hasPermi="'system:user:create'" type="primary" @click="openCreate">新增用户</el-button>
        <el-button v-hasPermi="'system:user:export'" @click="handleExport">导出 Excel</el-button>
        <el-button v-hasPermi="'system:user:import'" @click="importOpen = true">导入 Excel</el-button>
      </TableToolbar>

      <el-table v-loading="loading" :data="list" border stripe>
        <el-table-column v-if="colVisible('id')" prop="id" label="ID" width="70" />
        <el-table-column v-if="colVisible('username')" prop="username" label="用户名" width="120" />
        <el-table-column v-if="colVisible('nickname')" prop="nickname" label="昵称" width="120" />
        <el-table-column v-if="colVisible('deptName')" prop="deptName" label="部门" width="120" />
        <el-table-column v-if="colVisible('mobile')" prop="mobile" label="手机号" width="130" />
        <el-table-column v-if="colVisible('status')" label="状态" width="90">
          <template #default="{ row }">
            <el-switch
              :model-value="row.status === 0"
              :disabled="row.id === 1 || !permissionStore.hasPermission('system:user:update')"
              @change="(val: string | number | boolean) => handleToggleStatus(row, Boolean(val))"
            />
          </template>
        </el-table-column>
        <el-table-column v-if="colVisible('createTime')" label="创建时间" width="165">
          <template #default="{ row }">{{ row.createTime.replace('T', ' ').slice(0, 19) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="210" fixed="right">
          <template #default="{ row }">
            <el-button v-hasPermi="'system:user:update'" type="primary" link @click="openEdit(row.id)">编辑</el-button>
            <el-button v-hasPermi="'system:user:update'" type="warning" link @click="openResetPwd(row)">改密</el-button>
            <el-popconfirm title="确认删除该用户？" @confirm="handleDelete(row.id)">
              <template #reference>
                <el-button v-hasPermi="'system:user:delete'" type="danger" link :disabled="row.id === 1">删除</el-button>
              </template>
            </el-popconfirm>
          </template>
        </el-table-column>
      </el-table>

      <ProPagination
        v-model:page="query.pageNo"
        v-model:limit="query.pageSize"
        :total="total"
        @change="fetchList"
      />
    </div>

    <!-- Create / Edit Dialog -->
    <el-dialog v-model="dialogOpen" :title="form.id ? '编辑用户' : '新增用户'" width="560px" @closed="resetForm">
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="85px">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          <el-form-item label="用户名" prop="username">
            <el-input v-model="form.username" :disabled="Boolean(form.id)" />
          </el-form-item>
          <el-form-item label="昵称" prop="nickname">
            <el-input v-model="form.nickname" />
          </el-form-item>
          <el-form-item v-if="!form.id" label="初始密码" prop="password">
            <el-input v-model="form.password" type="password" show-password />
          </el-form-item>
          <el-form-item label="所属部门" prop="deptId">
            <el-tree-select
              v-model="form.deptId"
              :data="deptTree"
              :props="{ label: 'name', value: 'id', children: 'children' }"
              check-strictly
              class="w-full"
            />
          </el-form-item>
          <el-form-item label="手机号" prop="mobile">
            <el-input v-model="form.mobile" />
          </el-form-item>
          <el-form-item label="邮箱" prop="email">
            <el-input v-model="form.email" />
          </el-form-item>
        </div>

        <el-form-item label="分配角色" prop="roleIds">
          <el-select v-model="form.roleIds" multiple class="w-full" placeholder="请选择角色">
            <el-option v-for="r in roleOptions" :key="r.id" :label="r.name" :value="r.id" />
          </el-select>
        </el-form-item>

        <el-form-item label="所属岗位" prop="postIds">
          <el-select v-model="form.postIds" multiple class="w-full" placeholder="请选择岗位">
            <el-option v-for="p in postOptions" :key="p.id" :label="p.name" :value="p.id" />
          </el-select>
        </el-form-item>

        <el-form-item label="状态" prop="status">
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

    <!-- Import Excel Dialog -->
    <el-dialog v-model="importOpen" title="批量导入用户" width="460px">
      <div class="space-y-4">
        <div class="flex items-center justify-between text-sm text-slate-600 dark:text-slate-300">
          <span>请按标准模板填写后上传 .xlsx 文件</span>
          <el-button type="primary" link @click="downloadTemplate">下载模板</el-button>
        </div>
        <el-upload drag accept=".xlsx" :show-file-list="false" :http-request="handleImportFile">
          <el-icon class="el-icon--upload"><UploadFilled /></el-icon>
          <div class="el-upload__text">拖拽文件到此处，或 <em>点击上传</em></div>
        </el-upload>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox, type FormInstance, type FormRules, type UploadRequestOptions } from 'element-plus';
import {
  deleteAdminApiSystemUserDelete,
  getAdminApiSystemDeptSimpleList,
  getAdminApiSystemPostSimpleList,
  getAdminApiSystemRoleSimpleList,
  getAdminApiSystemUserGet,
  getAdminApiSystemUserPage,
  postAdminApiSystemUserCreate,
  putAdminApiSystemUserUpdate,
  putAdminApiSystemUserUpdatePassword,
  putAdminApiSystemUserUpdateStatus,
  unwrapApi,
} from '@/api';
import DictSelect from '@/components/DictSelect.vue';
import ProPagination from '@/components/ProPagination.vue';
import TableToolbar, { type TableColumnToggle } from '@/components/TableToolbar.vue';
import { useTable } from '@/hooks/useTable';
import { usePermissionStore } from '@/store/modules/permission';
import { downloadBlob, uploadMultipart } from '@/utils/request';

defineOptions({ name: 'SystemUser' });

interface UserItem {
  id: number;
  username: string;
  nickname: string;
  deptId: number;
  deptName: string;
  mobile: string;
  email: string;
  status: number;
  remark: string;
  createTime: string;
}

interface DeptNode {
  id: number;
  name: string;
  children?: DeptNode[];
}

const permissionStore = usePermissionStore();
const showSearch = ref(true);
const deptKeyword = ref('');
const deptTreeRef = ref();
const deptTree = ref<DeptNode[]>([]);
const roleOptions = ref<Array<{ id: number; name: string }>>([]);
const postOptions = ref<Array<{ id: number; name: string }>>([]);

const columns = ref<TableColumnToggle[]>([
  { key: 'id', label: 'ID', visible: true },
  { key: 'username', label: '用户名', visible: true },
  { key: 'nickname', label: '昵称', visible: true },
  { key: 'deptName', label: '部门', visible: true },
  { key: 'mobile', label: '手机号', visible: true },
  { key: 'status', label: '状态', visible: true },
  { key: 'createTime', label: '创建时间', visible: true },
]);

function colVisible(key: string) {
  return columns.value.find((c) => c.key === key)?.visible ?? true;
}

const { loading, list, total, query, fetchList, handleSearch, handleReset, afterDelete } = useTable<
  UserItem,
  { username: string; mobile: string; status: number | undefined; deptId: number | undefined }
>(
  (params, signal) =>
    unwrapApi(
      getAdminApiSystemUserPage(
        {
          pageNo: params.pageNo,
          pageSize: params.pageSize,
          username: params.username || undefined,
          mobile: params.mobile || undefined,
          status: params.status,
          deptId: params.deptId,
        },
        { signal }
      )
    ),
  { username: '', mobile: '', status: undefined, deptId: undefined }
);

watch(deptKeyword, (val) => {
  deptTreeRef.value?.filter(val);
});

function filterDeptNode(value: string, data: DeptNode) {
  if (!value) return true;
  return data.name.toLowerCase().includes(value.toLowerCase());
}

function onDeptClick(node: DeptNode) {
  query.deptId = node.id;
  handleSearch();
}

function clearDeptFilter() {
  query.deptId = undefined;
  deptTreeRef.value?.setCurrentKey(null);
  handleSearch();
}

function resetAll() {
  deptTreeRef.value?.setCurrentKey(null);
  handleReset();
}

const dialogOpen = ref(false);
const importOpen = ref(false);
const submitting = ref(false);
const formRef = ref<FormInstance>();

const initialForm = () => ({
  id: 0,
  username: '',
  password: '',
  nickname: '',
  deptId: undefined as number | undefined,
  mobile: '',
  email: '',
  status: 0,
  remark: '',
  roleIds: [] as number[],
  postIds: [] as number[],
});

const form = reactive(initialForm());

const formRules: FormRules = {
  username: [{ required: true, min: 2, message: '用户名至少 2 个字符', trigger: 'blur' }],
  nickname: [{ required: true, message: '请输入昵称', trigger: 'blur' }],
  password: [
    {
      validator: (_rule, val, cb) => {
        if (!form.id && String(val || '').length < 6) cb(new Error('初始密码至少 6 位'));
        else cb();
      },
      trigger: 'blur',
    },
  ],
  deptId: [{ required: true, message: '请选择部门', trigger: 'change' }],
};

function resetForm() {
  Object.assign(form, initialForm());
  formRef.value?.clearValidate();
}

function openCreate() {
  resetForm();
  form.deptId = query.deptId ?? deptTree.value[0]?.id;
  dialogOpen.value = true;
}

async function openEdit(id: number) {
  resetForm();
  const detail = await unwrapApi(getAdminApiSystemUserGet({ id }));
  Object.assign(form, {
    id: detail.id,
    username: detail.username,
    nickname: detail.nickname,
    deptId: detail.deptId,
    mobile: detail.mobile,
    email: detail.email,
    status: detail.status,
    remark: detail.remark,
    roleIds: detail.roleIds,
    postIds: detail.postIds,
  });
  dialogOpen.value = true;
}

async function handleSubmit() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  const deptId = form.deptId;
  if (!deptId) return;
  submitting.value = true;
  try {
    if (form.id) {
      const { password: _p, username: _u, ...payload } = form;
      await unwrapApi(putAdminApiSystemUserUpdate({ ...payload, deptId }));
      ElMessage.success('用户已更新');
    } else {
      const { id: _i, ...payload } = form;
      await unwrapApi(postAdminApiSystemUserCreate({ ...payload, deptId }));
      ElMessage.success('用户已创建');
    }
    dialogOpen.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleToggleStatus(row: UserItem, enabled: boolean) {
  const nextStatus = enabled ? 0 : 1;
  await unwrapApi(putAdminApiSystemUserUpdateStatus({ id: row.id, status: nextStatus }));
  row.status = nextStatus;
  ElMessage.success(enabled ? '已启用用户' : '已停用用户');
}

async function openResetPwd(row: UserItem) {
  try {
    const { value } = await ElMessageBox.prompt(`为用户 "${row.username}" 设置新密码（至少6位）`, '重置密码', {
      inputType: 'password',
      inputValidator: (v) => (v && v.length >= 6 ? true : '密码长度至少 6 位'),
    });
    await unwrapApi(putAdminApiSystemUserUpdatePassword({ id: row.id, password: value }));
    ElMessage.success('密码已重置');
  } catch {
    // cancelled
  }
}

async function handleDelete(id: number) {
  await unwrapApi(deleteAdminApiSystemUserDelete({ id }));
  ElMessage.success('删除成功');
  afterDelete();
}

async function handleExport() {
  await downloadBlob('/system/user/export', { username: query.username || undefined, status: query.status, deptId: query.deptId }, 'users.xlsx');
}

async function downloadTemplate() {
  await downloadBlob('/system/user/import-template', undefined, 'user-import-template.xlsx');
}

async function handleImportFile(opts: UploadRequestOptions) {
  const res = await uploadMultipart<{ created: number; skipped: number; errors: string[] }>('/system/user/import', opts.file);
  if (res.created === 0 && res.errors.length > 0) {
    ElMessage.warning(`导入失败（跳过 ${res.skipped} 条）：${res.errors[0]}`);
  } else if (res.skipped > 0 && res.errors.length > 0) {
    ElMessage.warning(`导入完成：新增 ${res.created} 条，跳过 ${res.skipped} 条（${res.errors[0]}）`);
  } else {
    ElMessage.success(`导入完成：新增 ${res.created} 条，跳过 ${res.skipped} 条`);
  }
  importOpen.value = false;
  await fetchList();
}

async function loadRefs() {
  const [depts, roles, posts] = await Promise.all([
    permissionStore.hasPermission('system:dept:query')
      ? unwrapApi(getAdminApiSystemDeptSimpleList()).catch(() => [])
      : Promise.resolve([]),
    permissionStore.hasPermission('system:role:query')
      ? unwrapApi(getAdminApiSystemRoleSimpleList()).catch(() => [])
      : Promise.resolve([]),
    permissionStore.hasPermission('system:post:query')
      ? unwrapApi(getAdminApiSystemPostSimpleList()).catch(() => [])
      : Promise.resolve([]),
  ]);
  deptTree.value = depts;
  if (dialogOpen.value && !form.id && form.deptId === undefined && depts[0]?.id) {
    form.deptId = query.deptId ?? depts[0].id;
  }
  roleOptions.value = roles;
  postOptions.value = posts;
}

onMounted(() => {
  void loadRefs();
  void fetchList();
});
</script>
