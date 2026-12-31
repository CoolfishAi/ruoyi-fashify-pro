<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <el-input v-model="searchName" placeholder="菜单名称" clearable style="width: 200px" @keyup.enter="fetchList" />
      <el-button type="primary" @click="fetchList">查询</el-button>
      <el-button @click="resetSearch">重置</el-button>
    </div>

    <TableToolbar @refresh="fetchList">
      <el-button v-hasPermi="'system:menu:create'" type="primary" @click="openCreate(0)">新增菜单</el-button>
      <el-button @click="toggleExpandAll">{{ expandAll ? '全部折叠' : '全部展开' }}</el-button>
    </TableToolbar>

    <el-table
      v-if="tableVisible"
      v-loading="loading"
      :data="treeData"
      row-key="id"
      :default-expand-all="expandAll"
      border
      stripe
    >
      <el-table-column prop="name" label="菜单名称" min-width="180">
        <template #default="{ row }">
          <span class="inline-flex items-center gap-1.5">
            <el-icon v-if="row.icon"><component :is="row.icon" /></el-icon>
            <span>{{ row.name }}</span>
          </span>
        </template>
      </el-table-column>
      <el-table-column label="类型" width="85">
        <template #default="{ row }">
          <DictTag type="sys_menu_type" :value="row.type" />
        </template>
      </el-table-column>
      <el-table-column prop="path" label="路由路径" width="160" show-overflow-tooltip />
      <el-table-column prop="component" label="组件路径" width="180" show-overflow-tooltip />
      <el-table-column prop="permission" label="权限标识" width="180" show-overflow-tooltip />
      <el-table-column prop="sort" label="排序" width="70" />
      <el-table-column label="状态" width="85">
        <template #default="{ row }">
          <DictTag type="sys_common_status" :value="row.status" />
        </template>
      </el-table-column>
      <el-table-column label="操作" width="190" fixed="right">
        <template #default="{ row }">
          <el-button v-if="row.type !== 3" v-hasPermi="'system:menu:create'" type="success" link @click="openCreate(row.id)">
            新增下级
          </el-button>
          <el-button v-hasPermi="'system:menu:update'" type="primary" link @click="openEdit(row)">编辑</el-button>
          <el-popconfirm title="确认删除该菜单？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button v-hasPermi="'system:menu:delete'" type="danger" link>删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogOpen" :title="form.id ? '编辑菜单' : '新增菜单'" width="560px" @closed="resetForm">
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="90px">
        <el-form-item label="上级菜单">
          <el-tree-select
            v-model="form.parentId"
            :data="parentTreeOptions"
            :props="{ label: 'name', value: 'id', children: 'children' }"
            check-strictly
            class="w-full"
          />
        </el-form-item>
        <el-form-item label="菜单类型" prop="type">
          <el-radio-group v-model="form.type">
            <el-radio :value="1">目录</el-radio>
            <el-radio :value="2">菜单</el-radio>
            <el-radio :value="3">按钮</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="名称" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item v-if="form.type !== 3" label="图标">
          <IconPicker v-model="form.icon" />
        </el-form-item>
        <el-form-item v-if="form.type !== 3" label="路由地址" prop="path">
          <el-input v-model="form.path" placeholder="如 /system/user" />
        </el-form-item>
        <el-form-item v-if="form.type === 2" label="组件路径">
          <el-input v-model="form.component" placeholder="如 system/user/index" />
        </el-form-item>
        <el-form-item v-if="form.type !== 1" label="权限标识">
          <el-input v-model="form.permission" placeholder="如 system:user:create" />
        </el-form-item>
        <div class="grid grid-cols-2 gap-4">
          <el-form-item label="排序">
            <el-input-number v-model="form.sort" :min="0" />
          </el-form-item>
          <el-form-item label="状态">
            <el-radio-group v-model="form.status">
              <el-radio :value="0">正常</el-radio>
              <el-radio :value="1">停用</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item v-if="form.type !== 3" label="侧栏可见">
            <el-switch v-model="form.visible" />
          </el-form-item>
          <el-form-item v-if="form.type === 2" label="页面缓存">
            <el-switch v-model="form.keepAlive" />
          </el-form-item>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="dialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref } from 'vue';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import {
  deleteAdminApiSystemMenuDelete,
  getAdminApiSystemMenuList,
  postAdminApiSystemMenuCreate,
  putAdminApiSystemMenuUpdate,
  unwrapApi,
} from '@/api';
import DictTag from '@/components/DictTag.vue';
import IconPicker from '@/components/IconPicker.vue';
import TableToolbar from '@/components/TableToolbar.vue';

defineOptions({ name: 'SystemMenu' });

interface MenuRow {
  id: number;
  parentId: number;
  name: string;
  permission: string;
  type: number;
  sort: number;
  path: string;
  component: string;
  icon: string;
  visible: boolean;
  keepAlive: boolean;
  status: number;
  children?: MenuRow[];
}

const loading = ref(false);
const submitting = ref(false);
const dialogOpen = ref(false);
const expandAll = ref(true);
const tableVisible = ref(true);
const searchName = ref('');
const treeData = ref<MenuRow[]>([]);
const formRef = ref<FormInstance>();

const initialForm = () => ({
  id: 0,
  parentId: 0,
  name: '',
  permission: '',
  type: 2,
  sort: 0,
  path: '',
  component: '',
  icon: '',
  visible: true,
  keepAlive: true,
  status: 0,
});
const form = reactive(initialForm());

const formRules: FormRules = {
  name: [{ required: true, message: '请输入菜单名称', trigger: 'blur' }],
  path: [
    {
      validator: (_rule, val, cb) => {
        if (form.type !== 3 && !String(val || '').trim()) cb(new Error('目录或菜单必须填写路由地址'));
        else cb();
      },
      trigger: 'blur',
    },
  ],
};

const parentTreeOptions = computed(() => [{ id: 0, name: '顶级目录', children: treeData.value }]);

async function fetchList() {
  loading.value = true;
  try {
    treeData.value = await unwrapApi(getAdminApiSystemMenuList({ name: searchName.value || undefined }));
  } finally {
    loading.value = false;
  }
}

function resetSearch() {
  searchName.value = '';
  void fetchList();
}

async function toggleExpandAll() {
  tableVisible.value = false;
  expandAll.value = !expandAll.value;
  await nextTick();
  tableVisible.value = true;
}

function resetForm() {
  Object.assign(form, initialForm());
  formRef.value?.clearValidate();
}

function openCreate(parentId = 0) {
  resetForm();
  form.parentId = parentId;
  dialogOpen.value = true;
}

function openEdit(row: MenuRow) {
  resetForm();
  Object.assign(form, {
    id: row.id,
    parentId: row.parentId,
    name: row.name,
    permission: row.permission,
    type: row.type,
    sort: row.sort,
    path: row.path,
    component: row.component,
    icon: row.icon,
    visible: row.visible,
    keepAlive: row.keepAlive,
    status: row.status,
  });
  dialogOpen.value = true;
}

async function handleSubmit() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  submitting.value = true;
  try {
    if (form.id) {
      await unwrapApi(putAdminApiSystemMenuUpdate(form));
      ElMessage.success('菜单已更新');
    } else {
      const { id: _i, ...payload } = form;
      await unwrapApi(postAdminApiSystemMenuCreate(payload));
      ElMessage.success('菜单已创建');
    }
    dialogOpen.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await unwrapApi(deleteAdminApiSystemMenuDelete({ id }));
  ElMessage.success('删除成功');
  await fetchList();
}

onMounted(() => {
  void fetchList();
});
</script>
