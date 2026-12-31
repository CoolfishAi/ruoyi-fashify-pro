<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <el-input v-model="searchName" placeholder="部门名称" clearable style="width: 200px" @keyup.enter="fetchList" />
      <el-button type="primary" @click="fetchList">查询</el-button>
      <el-button @click="resetSearch">重置</el-button>
    </div>

    <TableToolbar @refresh="fetchList">
      <el-button v-hasPermi="'system:dept:create'" type="primary" @click="openCreate()">新增部门</el-button>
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
      <el-table-column prop="name" label="部门名称" min-width="180" />
      <el-table-column prop="leader" label="负责人" width="120" />
      <el-table-column prop="phone" label="联系电话" width="140" />
      <el-table-column prop="email" label="邮箱" width="190" show-overflow-tooltip />
      <el-table-column prop="sort" label="排序" width="80" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <DictTag type="sys_common_status" :value="row.status" />
        </template>
      </el-table-column>
      <el-table-column label="操作" width="195" fixed="right">
        <template #default="{ row }">
          <el-button v-hasPermi="'system:dept:create'" type="success" link @click="openCreate(row.id)">新增下级</el-button>
          <el-button v-hasPermi="'system:dept:update'" type="primary" link @click="openEdit(row)">编辑</el-button>
          <el-popconfirm title="确认删除该部门？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button v-hasPermi="'system:dept:delete'" type="danger" link :disabled="row.parentId === 0">删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogOpen" :title="form.id ? '编辑部门' : '新增部门'" width="500px" @closed="resetForm">
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="85px">
        <el-form-item label="上级部门">
          <el-tree-select
            v-model="form.parentId"
            :data="parentOptions"
            :props="{ label: 'name', value: 'id', children: 'children' }"
            check-strictly
            class="w-full"
          />
        </el-form-item>
        <el-form-item label="部门名称" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="负责人">
          <el-input v-model="form.leader" />
        </el-form-item>
        <el-form-item label="联系电话">
          <el-input v-model="form.phone" />
        </el-form-item>
        <el-form-item label="邮箱">
          <el-input v-model="form.email" />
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
  deleteAdminApiSystemDeptDelete,
  getAdminApiSystemDeptList,
  postAdminApiSystemDeptCreate,
  putAdminApiSystemDeptUpdate,
  unwrapApi,
} from '@/api';
import DictTag from '@/components/DictTag.vue';
import TableToolbar from '@/components/TableToolbar.vue';

defineOptions({ name: 'SystemDept' });

interface DeptRow {
  id: number;
  parentId: number;
  name: string;
  sort: number;
  leader: string;
  phone: string;
  email: string;
  status: number;
  children?: DeptRow[];
}

const loading = ref(false);
const submitting = ref(false);
const dialogOpen = ref(false);
const expandAll = ref(true);
const tableVisible = ref(true);
const searchName = ref('');
const treeData = ref<DeptRow[]>([]);
const formRef = ref<FormInstance>();

const initialForm = () => ({ id: 0, parentId: 0, name: '', sort: 0, leader: '', phone: '', email: '', status: 0 });
const form = reactive(initialForm());

const formRules: FormRules = {
  name: [{ required: true, message: '请输入部门名称', trigger: 'blur' }],
};

const parentOptions = computed(() => [{ id: 0, name: '顶级部门', children: treeData.value }]);

async function fetchList() {
  loading.value = true;
  try {
    treeData.value = await unwrapApi(getAdminApiSystemDeptList({ name: searchName.value || undefined }));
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

function openCreate(parentId?: number) {
  resetForm();
  form.parentId = parentId ?? treeData.value[0]?.id ?? 0;
  dialogOpen.value = true;
}

function openEdit(row: DeptRow) {
  resetForm();
  Object.assign(form, {
    id: row.id,
    parentId: row.parentId,
    name: row.name,
    sort: row.sort,
    leader: row.leader,
    phone: row.phone,
    email: row.email,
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
      await unwrapApi(putAdminApiSystemDeptUpdate(form));
      ElMessage.success('部门已更新');
    } else {
      const { id: _i, ...payload } = form;
      await unwrapApi(postAdminApiSystemDeptCreate(payload));
      ElMessage.success('部门已创建');
    }
    dialogOpen.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await unwrapApi(deleteAdminApiSystemDeptDelete({ id }));
  ElMessage.success('删除成功');
  await fetchList();
}

onMounted(() => {
  void fetchList();
});
</script>
