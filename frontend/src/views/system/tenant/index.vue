<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <el-tabs v-model="activeTab">
      <el-tab-pane label="租户列表" name="tenant">
        <div class="flex flex-wrap items-center gap-2 mb-4">
          <el-input v-model="tenantTable.query.name" placeholder="租户名称" clearable style="width: 200px" @keyup.enter="tenantTable.handleSearch" />
          <el-button type="primary" @click="tenantTable.handleSearch">查询</el-button>
          <el-button @click="tenantTable.handleReset">重置</el-button>
        </div>

        <TableToolbar @refresh="tenantTable.fetchList">
          <el-button v-hasPermi="'system:tenant:create'" type="primary" @click="openTenantCreate">新增租户</el-button>
        </TableToolbar>

        <el-table v-loading="tenantTable.loading.value" :data="tenantTable.list.value" border stripe>
          <el-table-column prop="id" label="租户ID" width="80" />
          <el-table-column prop="name" label="租户名称" width="160" />
          <el-table-column label="套餐" width="140">
            <template #default="{ row }">{{ pkgName(row.packageId) }}</template>
          </el-table-column>
          <el-table-column prop="contactName" label="联系人" width="110" />
          <el-table-column prop="accountCount" label="账号额度" width="95" />
          <el-table-column label="过期时间" width="120">
            <template #default="{ row }">{{ row.expireTime.slice(0, 10) }}</template>
          </el-table-column>
          <el-table-column label="状态" width="85">
            <template #default="{ row }">
              <DictTag type="sys_common_status" :value="row.status" />
            </template>
          </el-table-column>
          <el-table-column label="操作" width="150" fixed="right">
            <template #default="{ row }">
              <el-button v-hasPermi="'system:tenant:update'" type="primary" link @click="openTenantEdit(row)">编辑</el-button>
              <el-popconfirm title="确认删除该租户？" @confirm="deleteTenant(row.id)">
                <template #reference>
                  <el-button v-hasPermi="'system:tenant:delete'" type="danger" link :disabled="row.id === 1">删除</el-button>
                </template>
              </el-popconfirm>
            </template>
          </el-table-column>
        </el-table>

        <ProPagination
          v-model:page="tenantTable.query.pageNo"
          v-model:limit="tenantTable.query.pageSize"
          :total="tenantTable.total.value"
          @change="tenantTable.fetchList"
        />
      </el-tab-pane>

      <el-tab-pane label="租户套餐" name="package">
        <TableToolbar @refresh="pkgTable.fetchList">
          <el-button v-hasPermi="'system:tenant:create'" type="primary" @click="openPkgCreate">新增套餐</el-button>
        </TableToolbar>

        <el-table v-loading="pkgTable.loading.value" :data="pkgTable.list.value" border stripe>
          <el-table-column prop="id" label="ID" width="75" />
          <el-table-column prop="name" label="套餐名称" width="180" />
          <el-table-column label="菜单权限数" width="110">
            <template #default="{ row }">{{ row.menuIds.length }} 项</template>
          </el-table-column>
          <el-table-column label="状态" width="85">
            <template #default="{ row }">
              <DictTag type="sys_common_status" :value="row.status" />
            </template>
          </el-table-column>
          <el-table-column prop="remark" label="备注" show-overflow-tooltip />
          <el-table-column label="操作" width="140">
            <template #default="{ row }">
              <el-button v-hasPermi="'system:tenant:update'" type="primary" link @click="openPkgEdit(row)">编辑</el-button>
              <el-popconfirm title="确认删除套餐？" @confirm="deletePkg(row.id)">
                <template #reference>
                  <el-button v-hasPermi="'system:tenant:delete'" type="danger" link :disabled="row.id === 1">删除</el-button>
                </template>
              </el-popconfirm>
            </template>
          </el-table-column>
        </el-table>

        <ProPagination
          v-model:page="pkgTable.query.pageNo"
          v-model:limit="pkgTable.query.pageSize"
          :total="pkgTable.total.value"
          @change="pkgTable.fetchList"
        />
      </el-tab-pane>
    </el-tabs>

    <!-- Tenant Dialog -->
    <el-dialog v-model="tenantDialogOpen" :title="tenantForm.id ? '编辑租户' : '新增租户'" width="540px" @closed="resetTenantForm">
      <el-form ref="tenantFormRef" :model="tenantForm" :rules="tenantRules" label-width="95px">
        <el-form-item label="租户名称" prop="name">
          <el-input v-model="tenantForm.name" />
        </el-form-item>
        <el-form-item label="租户套餐" prop="packageId">
          <el-select v-model="tenantForm.packageId" class="w-full">
            <el-option v-for="p in packageOptions" :key="p.id" :label="p.name" :value="p.id" />
          </el-select>
        </el-form-item>
        <div class="grid grid-cols-2 gap-x-4">
          <el-form-item label="联系人">
            <el-input v-model="tenantForm.contactName" />
          </el-form-item>
          <el-form-item label="联系电话">
            <el-input v-model="tenantForm.contactMobile" />
          </el-form-item>
          <el-form-item label="账号额度">
            <el-input-number v-model="tenantForm.accountCount" :min="1" :max="99999" class="w-full" />
          </el-form-item>
          <el-form-item label="过期时间" prop="expireTime">
            <el-date-picker v-model="tenantForm.expireTime" type="date" value-format="YYYY-MM-DD[T]HH:mm:ss.000[Z]" class="w-full" />
          </el-form-item>
        </div>
        <el-form-item label="绑定域名">
          <el-input v-model="tenantForm.domain" placeholder="可选，如 tenant-a.example.com" />
        </el-form-item>
        <div v-if="!tenantForm.id" class="grid grid-cols-2 gap-x-4">
          <el-form-item label="初始管理员">
            <el-input v-model="tenantForm.adminUsername" placeholder="可选，如 admin" />
          </el-form-item>
          <el-form-item label="管理员密码">
            <el-input v-model="tenantForm.adminPassword" type="password" show-password placeholder="至少6位" />
          </el-form-item>
        </div>
        <el-form-item label="状态">
          <el-radio-group v-model="tenantForm.status">
            <el-radio :value="0">正常</el-radio>
            <el-radio :value="1">停用</el-radio>
          </el-radio-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="tenantDialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitTenant">保存</el-button>
      </template>
    </el-dialog>

    <!-- Tenant Package Dialog -->
    <el-dialog v-model="pkgDialogOpen" :title="pkgForm.id ? '编辑套餐' : '新增套餐'" width="520px" @closed="resetPkgForm">
      <el-form ref="pkgFormRef" :model="pkgForm" :rules="pkgRules" label-width="85px">
        <el-form-item label="套餐名称" prop="name">
          <el-input v-model="pkgForm.name" />
        </el-form-item>
        <el-form-item label="包含菜单">
          <div class="w-full border dark:border-slate-700 rounded p-2 max-h-64 overflow-y-auto">
            <el-tree
              ref="pkgTreeRef"
              :data="menuTree"
              :props="{ label: 'name', children: 'children' }"
              node-key="id"
              show-checkbox
              default-expand-all
              check-strictly
            />
          </div>
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="pkgForm.status">
            <el-radio :value="0">正常</el-radio>
            <el-radio :value="1">停用</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="pkgForm.remark" type="textarea" :rows="2" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="pkgDialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitPkg">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, reactive, ref } from 'vue';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import {
  deleteAdminApiSystemTenantDelete,
  deleteAdminApiSystemTenantPackageDelete,
  getAdminApiSystemMenuSimpleList,
  getAdminApiSystemTenantPackagePage,
  getAdminApiSystemTenantPackageSimpleList,
  getAdminApiSystemTenantPage,
  postAdminApiSystemTenantCreate,
  postAdminApiSystemTenantPackageCreate,
  putAdminApiSystemTenantPackageUpdate,
  putAdminApiSystemTenantUpdate,
  unwrapApi,
} from '@/api';
import DictTag from '@/components/DictTag.vue';
import ProPagination from '@/components/ProPagination.vue';
import TableToolbar from '@/components/TableToolbar.vue';
import { useTable } from '@/hooks/useTable';

defineOptions({ name: 'SystemTenant' });

interface TenantRow {
  id: number;
  name: string;
  packageId: number;
  contactName: string;
  contactMobile: string;
  domain: string;
  status: number;
  accountCount: number;
  expireTime: string;
  remark: string;
}

interface PackageRow {
  id: number;
  name: string;
  status: number;
  menuIds: number[];
  remark: string;
}

interface MenuTreeOpt {
  id: number;
  parentId: number;
  name: string;
  children?: MenuTreeOpt[];
}

const activeTab = ref('tenant');
const submitting = ref(false);
const packageOptions = ref<Array<{ id: number; name: string }>>([]);
const menuTree = ref<MenuTreeOpt[]>([]);

const tenantTable = useTable<TenantRow, { name: string }>(
  (params, signal) =>
    unwrapApi(
      getAdminApiSystemTenantPage(
        { pageNo: params.pageNo, pageSize: params.pageSize, name: params.name || undefined },
        { signal }
      )
    ),
  { name: '' }
);

const pkgTable = useTable<PackageRow, Record<string, never>>(
  (params, signal) =>
    unwrapApi(
      getAdminApiSystemTenantPackagePage({ pageNo: params.pageNo, pageSize: params.pageSize }, { signal })
    ),
  {}
);

function pkgName(id: number) {
  return packageOptions.value.find((p) => p.id === id)?.name ?? `#${id}`;
}

const tenantDialogOpen = ref(false);
const tenantFormRef = ref<FormInstance>();
const initialTenantForm = () => ({
  id: 0,
  name: '',
  packageId: 1,
  contactName: '',
  contactMobile: '',
  domain: '',
  accountCount: 100,
  status: 0,
  expireTime: '2099-12-31T00:00:00.000Z',
  remark: '',
  adminUsername: '',
  adminPassword: '',
});
const tenantForm = reactive(initialTenantForm());
const tenantRules: FormRules = {
  name: [{ required: true, message: '请输入租户名称', trigger: 'blur' }],
  packageId: [{ required: true, message: '请选择套餐', trigger: 'change' }],
  expireTime: [{ required: true, message: '请选择过期时间', trigger: 'change' }],
};

function resetTenantForm() {
  Object.assign(tenantForm, initialTenantForm());
  tenantFormRef.value?.clearValidate();
}

function openTenantCreate() {
  resetTenantForm();
  tenantDialogOpen.value = true;
}

function openTenantEdit(row: TenantRow) {
  resetTenantForm();
  Object.assign(tenantForm, row);
  tenantDialogOpen.value = true;
}

async function submitTenant() {
  const valid = await tenantFormRef.value?.validate().catch(() => false);
  if (!valid) return;
  submitting.value = true;
  try {
    if (tenantForm.id) {
      const { adminUsername: _u, adminPassword: _p, ...payload } = tenantForm;
      await unwrapApi(putAdminApiSystemTenantUpdate(payload));
      ElMessage.success('租户已更新');
    } else {
      const { id: _i, ...rest } = tenantForm;
      await unwrapApi(
        postAdminApiSystemTenantCreate({
          ...rest,
          adminUsername: rest.adminUsername || undefined,
          adminPassword: rest.adminPassword || undefined,
        })
      );
      ElMessage.success('租户已创建');
    }
    tenantDialogOpen.value = false;
    await tenantTable.fetchList();
  } finally {
    submitting.value = false;
  }
}

async function deleteTenant(id: number) {
  await unwrapApi(deleteAdminApiSystemTenantDelete({ id }));
  ElMessage.success('删除成功');
  tenantTable.afterDelete();
}

// Package CRUD
const pkgDialogOpen = ref(false);
const pkgFormRef = ref<FormInstance>();
const pkgTreeRef = ref();
const initialPkgForm = () => ({ id: 0, name: '', status: 0, menuIds: [] as number[], remark: '' });
const pkgForm = reactive(initialPkgForm());
const pkgRules: FormRules = { name: [{ required: true, message: '请输入套餐名称', trigger: 'blur' }] };

function resetPkgForm() {
  Object.assign(pkgForm, initialPkgForm());
  pkgFormRef.value?.clearValidate();
}

async function openPkgCreate() {
  resetPkgForm();
  pkgDialogOpen.value = true;
  await nextTick();
  pkgTreeRef.value?.setCheckedKeys([]);
}

async function openPkgEdit(row: PackageRow) {
  resetPkgForm();
  Object.assign(pkgForm, row);
  pkgDialogOpen.value = true;
  await nextTick();
  pkgTreeRef.value?.setCheckedKeys(row.menuIds);
}

async function submitPkg() {
  const valid = await pkgFormRef.value?.validate().catch(() => false);
  if (!valid) return;
  submitting.value = true;
  try {
    const menuIds = (pkgTreeRef.value?.getCheckedKeys() ?? []) as number[];
    if (pkgForm.id) {
      await unwrapApi(putAdminApiSystemTenantPackageUpdate({ ...pkgForm, menuIds }));
      ElMessage.success('套餐已更新');
    } else {
      const { id: _i, ...payload } = pkgForm;
      await unwrapApi(postAdminApiSystemTenantPackageCreate({ ...payload, menuIds }));
      ElMessage.success('套餐已创建');
    }
    pkgDialogOpen.value = false;
    await loadPackages();
    await pkgTable.fetchList();
  } finally {
    submitting.value = false;
  }
}

async function deletePkg(id: number) {
  await unwrapApi(deleteAdminApiSystemTenantPackageDelete({ id }));
  ElMessage.success('删除成功');
  await loadPackages();
  pkgTable.afterDelete();
}

async function loadPackages() {
  packageOptions.value = await unwrapApi(getAdminApiSystemTenantPackageSimpleList()).catch(() => []);
}

async function loadMenus() {
  const flat = await unwrapApi(getAdminApiSystemMenuSimpleList()).catch(() => []);
  const map = new Map<number, MenuTreeOpt>();
  const roots: MenuTreeOpt[] = [];
  for (const m of flat) map.set(m.id, { ...m, children: [] });
  for (const node of map.values()) {
    if (!node.parentId || !map.has(node.parentId)) roots.push(node);
    else map.get(node.parentId)!.children!.push(node);
  }
  menuTree.value = roots;
}

onMounted(() => {
  void loadPackages();
  void loadMenus();
  void tenantTable.fetchList();
  void pkgTable.fetchList();
});
</script>
