<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <div v-show="showSearch" class="flex flex-wrap items-center gap-2 mb-4">
      <el-input v-model="query.name" placeholder="角色名称" clearable style="width: 180px" @keyup.enter="handleSearch" />
      <el-input v-model="query.code" placeholder="角色编码" clearable style="width: 180px" @keyup.enter="handleSearch" />
      <div style="width: 130px">
        <DictSelect v-model="query.status" type="sys_common_status" placeholder="状态" />
      </div>
      <el-button type="primary" @click="handleSearch">查询</el-button>
      <el-button @click="handleReset">重置</el-button>
    </div>

    <TableToolbar v-model:show-search="showSearch" show-search-toggle @refresh="fetchList">
      <el-button v-hasPermi="'system:role:create'" type="primary" @click="openCreate">新增角色</el-button>
    </TableToolbar>

    <el-table v-loading="loading" :data="list" border stripe>
      <el-table-column prop="id" label="ID" width="75" />
      <el-table-column prop="name" label="角色名称" width="150" />
      <el-table-column prop="code" label="角色编码" width="150" />
      <el-table-column label="数据权限" width="130">
        <template #default="{ row }">
          <DictTag type="sys_data_scope" :value="row.dataScope" />
        </template>
      </el-table-column>
      <el-table-column prop="sort" label="排序" width="80" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <DictTag type="sys_common_status" :value="row.status" />
        </template>
      </el-table-column>
      <el-table-column prop="remark" label="备注" show-overflow-tooltip />
      <el-table-column label="操作" width="260" fixed="right">
        <template #default="{ row }">
          <el-button v-hasPermi="'system:role:update'" type="primary" link @click="openEdit(row)">编辑</el-button>
          <el-button v-hasPermi="'system:role:update'" type="success" link @click="openAssignMenu(row)">菜单权限</el-button>
          <el-button v-hasPermi="'system:role:update'" type="warning" link @click="openDataScope(row)">数据权限</el-button>
          <el-popconfirm title="确认删除该角色？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button v-hasPermi="'system:role:delete'" type="danger" link :disabled="row.code === 'super_admin'">
                删除
              </el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <ProPagination v-model:page="query.pageNo" v-model:limit="query.pageSize" :total="total" @change="fetchList" />

    <!-- Role CRUD Dialog -->
    <el-dialog v-model="dialogOpen" :title="form.id ? '编辑角色' : '新增角色'" width="480px" @closed="resetForm">
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="85px">
        <el-form-item label="角色名称" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="角色编码" prop="code">
          <el-input v-model="form.code" :disabled="form.code === 'super_admin'" />
        </el-form-item>
        <el-form-item label="排序" prop="sort">
          <el-input-number v-model="form.sort" :min="0" />
        </el-form-item>
        <el-form-item label="状态" prop="status">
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

    <!-- Assign Menu Tree Dialog -->
    <el-dialog v-model="menuDialogOpen" title="分配菜单权限" width="520px">
      <div class="mb-3 flex items-center justify-between">
        <span class="text-sm text-slate-500">角色：{{ activeRoleName }}</span>
        <el-checkbox v-model="menuCheckStrictly">父子独立勾选</el-checkbox>
      </div>
      <div class="border dark:border-slate-700 rounded p-3 max-h-80 overflow-y-auto">
        <el-tree
          ref="menuTreeRef"
          :data="menuTree"
          :props="{ label: 'name', children: 'children' }"
          node-key="id"
          show-checkbox
          default-expand-all
          :check-strictly="menuCheckStrictly"
        />
      </div>
      <template #footer>
        <el-button @click="menuDialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="saveAssignMenu">保存权限</el-button>
      </template>
    </el-dialog>

    <!-- Assign Data Scope Dialog -->
    <el-dialog v-model="scopeDialogOpen" title="配置数据权限" width="500px">
      <el-form label-width="90px">
        <el-form-item label="角色名称">
          <el-input :model-value="activeRoleName" disabled />
        </el-form-item>
        <el-form-item label="权限范围">
          <DictSelect v-model="scopeForm.dataScope" type="sys_data_scope" :clearable="false" />
        </el-form-item>
        <el-form-item v-if="scopeForm.dataScope === 2" label="自定义部门">
          <div class="w-full border dark:border-slate-700 rounded p-2 max-h-60 overflow-y-auto">
            <el-tree
              ref="deptTreeRef"
              :data="deptTree"
              :props="{ label: 'name', children: 'children' }"
              node-key="id"
              show-checkbox
              default-expand-all
              check-strictly
            />
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="scopeDialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="saveDataScope">保存范围</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, reactive, ref } from 'vue';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import {
  deleteAdminApiSystemRoleDelete,
  getAdminApiSystemDeptSimpleList,
  getAdminApiSystemMenuSimpleList,
  getAdminApiSystemRoleGet,
  getAdminApiSystemRolePage,
  postAdminApiSystemRoleCreate,
  putAdminApiSystemRoleAssignDataScope,
  putAdminApiSystemRoleAssignMenu,
  putAdminApiSystemRoleUpdate,
  unwrapApi,
} from '@/api';
import DictSelect from '@/components/DictSelect.vue';
import DictTag from '@/components/DictTag.vue';
import ProPagination from '@/components/ProPagination.vue';
import TableToolbar from '@/components/TableToolbar.vue';
import { useTable } from '@/hooks/useTable';

defineOptions({ name: 'SystemRole' });

interface RoleItem {
  id: number;
  name: string;
  code: string;
  sort: number;
  status: number;
  dataScope: number;
  dataScopeDeptIds: number[];
  remark: string;
}

interface TreeOption {
  id: number;
  parentId?: number;
  name: string;
  children?: TreeOption[];
}

const showSearch = ref(true);
const submitting = ref(false);
const dialogOpen = ref(false);
const menuDialogOpen = ref(false);
const scopeDialogOpen = ref(false);
const menuCheckStrictly = ref(true);
const activeRoleId = ref(0);
const activeRoleName = ref('');
const formRef = ref<FormInstance>();
const menuTreeRef = ref();
const deptTreeRef = ref();

const menuTree = ref<TreeOption[]>([]);
const deptTree = ref<TreeOption[]>([]);

const { loading, list, total, query, fetchList, handleSearch, handleReset, afterDelete } = useTable<
  RoleItem,
  { name: string; code: string; status: number | undefined }
>(
  (params, signal) =>
    unwrapApi(
      getAdminApiSystemRolePage(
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

const initialForm = () => ({ id: 0, name: '', code: '', sort: 0, status: 0, remark: '' });
const form = reactive(initialForm());
const scopeForm = reactive({ dataScope: 1 as number | undefined, dataScopeDeptIds: [] as number[] });

const formRules: FormRules = {
  name: [{ required: true, message: '请输入角色名称', trigger: 'blur' }],
  code: [{ required: true, message: '请输入角色编码', trigger: 'blur' }],
};

function buildTreeFromFlat(items: Array<{ id: number; parentId: number; name: string }>): TreeOption[] {
  const map = new Map<number, TreeOption>();
  const roots: TreeOption[] = [];
  for (const i of items) map.set(i.id, { ...i, children: [] });
  for (const n of map.values()) {
    if (!n.parentId || !map.has(n.parentId)) roots.push(n);
    else map.get(n.parentId)!.children!.push(n);
  }
  return roots;
}

function resetForm() {
  Object.assign(form, initialForm());
  formRef.value?.clearValidate();
}

function openCreate() {
  resetForm();
  dialogOpen.value = true;
}

function openEdit(row: RoleItem) {
  resetForm();
  Object.assign(form, { id: row.id, name: row.name, code: row.code, sort: row.sort, status: row.status, remark: row.remark });
  dialogOpen.value = true;
}

async function handleSubmit() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  submitting.value = true;
  try {
    if (form.id) {
      await unwrapApi(putAdminApiSystemRoleUpdate(form));
      ElMessage.success('角色已更新');
    } else {
      const { id: _i, ...payload } = form;
      await unwrapApi(postAdminApiSystemRoleCreate(payload));
      ElMessage.success('角色已创建');
    }
    dialogOpen.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function openAssignMenu(row: RoleItem) {
  activeRoleId.value = row.id;
  activeRoleName.value = row.name;
  menuCheckStrictly.value = true;
  const [flatMenus, detail] = await Promise.all([
    unwrapApi(getAdminApiSystemMenuSimpleList()),
    unwrapApi(getAdminApiSystemRoleGet({ id: row.id })),
  ]);
  menuTree.value = buildTreeFromFlat(flatMenus);
  menuDialogOpen.value = true;
  await nextTick();
  menuTreeRef.value?.setCheckedKeys(detail.menuIds);
}

async function saveAssignMenu() {
  submitting.value = true;
  try {
    const checked = (menuTreeRef.value?.getCheckedKeys() ?? []) as number[];
    const half = (menuTreeRef.value?.getHalfCheckedKeys() ?? []) as number[];
    const menuIds = [...new Set([...checked, ...half])];
    await unwrapApi(putAdminApiSystemRoleAssignMenu({ roleId: activeRoleId.value, menuIds }));
    ElMessage.success('菜单权限已更新');
    menuDialogOpen.value = false;
  } finally {
    submitting.value = false;
  }
}

async function openDataScope(row: RoleItem) {
  activeRoleId.value = row.id;
  activeRoleName.value = row.name;
  scopeForm.dataScope = row.dataScope;
  scopeForm.dataScopeDeptIds = row.dataScopeDeptIds ?? [];
  if (deptTree.value.length === 0) {
    deptTree.value = await unwrapApi(getAdminApiSystemDeptSimpleList());
  }
  scopeDialogOpen.value = true;
  await nextTick();
  if (scopeForm.dataScope === 2) {
    deptTreeRef.value?.setCheckedKeys(scopeForm.dataScopeDeptIds);
  }
}

async function saveDataScope() {
  submitting.value = true;
  try {
    const deptIds = scopeForm.dataScope === 2 ? ((deptTreeRef.value?.getCheckedKeys() ?? []) as number[]) : [];
    await unwrapApi(
      putAdminApiSystemRoleAssignDataScope({
        roleId: activeRoleId.value,
        dataScope: scopeForm.dataScope ?? 1,
        dataScopeDeptIds: deptIds,
      })
    );
    ElMessage.success('数据权限已更新');
    scopeDialogOpen.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await unwrapApi(deleteAdminApiSystemRoleDelete({ id }));
  ElMessage.success('删除成功');
  afterDelete();
}

onMounted(() => {
  void fetchList();
});
</script>
