<template>
  <el-card shadow="never">
    <div class="flex items-center justify-between mb-4">
      <span class="font-medium text-slate-700">菜单权限树</span>
      <div class="flex gap-2">
        <el-button @click="fetchList">刷新</el-button>
        <el-button type="primary" @click="openDialog()">新增菜单</el-button>
      </div>
    </div>

    <el-table :data="list" v-loading="loading" row-key="id" default-expand-all border>
      <el-table-column prop="name" label="菜单名称" min-width="160" />
      <el-table-column prop="permission" label="权限标识" min-width="160" />
      <el-table-column prop="path" label="路由路径" min-width="150" />
      <el-table-column prop="sort" label="排序" width="80" />
      <el-table-column label="类型" width="90">
        <template #default="{ row }">
          <el-tag v-if="row.type === 1" type="info">目录</el-tag>
          <el-tag v-else-if="row.type === 2" type="primary">菜单</el-tag>
          <el-tag v-else type="warning">按钮</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="160" fixed="right">
        <template #default="{ row }">
          <el-button type="primary" link @click="openDialog(row)">编辑</el-button>
          <el-popconfirm title="确认删除该菜单？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button type="danger" link>删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogVisible" :title="form.id ? '编辑菜单' : '新增菜单'" width="460px">
      <el-form :model="form" label-width="80px">
        <el-form-item label="父级ID">
          <el-input-number v-model="form.parentId" :min="0" />
        </el-form-item>
        <el-form-item label="菜单名称">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="类型">
          <el-radio-group v-model="form.type">
            <el-radio :value="1">目录</el-radio>
            <el-radio :value="2">菜单</el-radio>
            <el-radio :value="3">按钮</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="权限标识">
          <el-input v-model="form.permission" placeholder="如：system:user:query" />
        </el-form-item>
        <el-form-item label="路由路径">
          <el-input v-model="form.path" placeholder="如：/system/user" />
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number v-model="form.sort" :min="0" />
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

interface MenuItem {
  id: number;
  parentId: number;
  name: string;
  permission: string;
  path: string;
  sort: number;
  type: number;
  children?: MenuItem[];
}

const loading = ref(false);
const submitting = ref(false);
const dialogVisible = ref(false);
const list = ref<MenuItem[]>([]);
const form = reactive({ id: 0, parentId: 0, name: '', permission: '', type: 2, sort: 0, path: '' });

async function fetchList() {
  loading.value = true;
  try {
    list.value = await request.get<any, MenuItem[]>('/system/menu/list');
  } finally {
    loading.value = false;
  }
}

function openDialog(row?: MenuItem) {
  if (row) {
    Object.assign(form, {
      id: row.id,
      parentId: row.parentId ?? 0,
      name: row.name,
      permission: row.permission,
      type: row.type,
      sort: row.sort,
      path: row.path,
    });
  } else {
    Object.assign(form, { id: 0, parentId: 0, name: '', permission: '', type: 2, sort: 0, path: '' });
  }
  dialogVisible.value = true;
}

async function handleSubmit() {
  submitting.value = true;
  try {
    if (form.id) {
      await request.put('/system/menu/update', form);
      ElMessage.success('更新成功');
    } else {
      const { id: _id, ...payload } = form;
      await request.post('/system/menu/create', payload);
      ElMessage.success('创建成功');
    }
    dialogVisible.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await request.delete('/system/menu/delete', { params: { id } });
  ElMessage.success('删除成功');
  await fetchList();
}

onMounted(() => {
  void fetchList();
});
</script>
