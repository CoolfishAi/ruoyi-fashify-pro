<template>
  <el-card shadow="never">
    <div class="flex items-center justify-between mb-4">
      <span class="font-medium text-slate-700">部门组织架构</span>
      <div class="flex gap-2">
        <el-button @click="fetchList">刷新</el-button>
        <el-button type="primary" @click="openDialog()">新增部门</el-button>
      </div>
    </div>

    <el-table :data="list" v-loading="loading" row-key="id" default-expand-all border>
      <el-table-column prop="name" label="部门名称" min-width="200" />
      <el-table-column prop="sort" label="排序" width="100" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag :type="row.status === 0 ? 'success' : 'danger'">
            {{ row.status === 0 ? '正常' : '停用' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="160" fixed="right">
        <template #default="{ row }">
          <el-button type="primary" link @click="openDialog(row)">编辑</el-button>
          <el-popconfirm title="确认删除该部门？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button type="danger" link :disabled="row.id === 1">删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogVisible" :title="form.id ? '编辑部门' : '新增部门'" width="440px">
      <el-form :model="form" label-width="80px">
        <el-form-item label="父级ID">
          <el-input-number v-model="form.parentId" :min="0" />
        </el-form-item>
        <el-form-item label="部门名称">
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
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">确定</el-button>
      </template>
    </el-dialog>
  </el-card>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import request from '@/utils/request';

interface DeptItem {
  id: number;
  parentId: number;
  name: string;
  sort: number;
  status: number;
  children?: DeptItem[];
}

const loading = ref(false);
const submitting = ref(false);
const dialogVisible = ref(false);
const list = ref<DeptItem[]>([]);
const form = reactive({ id: 0, parentId: 1, name: '', sort: 0, status: 0 });

async function fetchList() {
  loading.value = true;
  try {
    list.value = await request.get<any, DeptItem[]>('/system/dept/list');
  } finally {
    loading.value = false;
  }
}

function openDialog(row?: DeptItem) {
  if (row) {
    Object.assign(form, {
      id: row.id,
      parentId: row.parentId ?? 0,
      name: row.name,
      sort: row.sort,
      status: row.status,
    });
  } else {
    Object.assign(form, { id: 0, parentId: 1, name: '', sort: 0, status: 0 });
  }
  dialogVisible.value = true;
}

async function handleSubmit() {
  submitting.value = true;
  try {
    if (form.id) {
      await request.put('/system/dept/update', form);
      ElMessage.success('更新成功');
    } else {
      const { id: _id, ...payload } = form;
      await request.post('/system/dept/create', payload);
      ElMessage.success('创建成功');
    }
    dialogVisible.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await request.delete('/system/dept/delete', { params: { id } });
  ElMessage.success('删除成功');
  await fetchList();
}

onMounted(() => {
  void fetchList();
});
</script>
