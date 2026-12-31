<template>
  <el-card shadow="never">
    <div class="flex items-center justify-between mb-4">
      <span class="font-medium text-slate-700">角色列表</span>
      <div class="flex gap-2">
        <el-button @click="fetchList">刷新</el-button>
        <el-button type="primary" @click="openDialog()">新增角色</el-button>
      </div>
    </div>

    <el-table :data="list" v-loading="loading" border stripe>
      <el-table-column prop="id" label="ID" width="80" />
      <el-table-column prop="name" label="角色名称" />
      <el-table-column prop="code" label="角色标识" />
      <el-table-column prop="sort" label="排序" width="90" />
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
          <el-popconfirm title="确认删除该角色？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button type="danger" link :disabled="row.code === 'super_admin'">删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <div class="flex justify-end mt-4">
      <el-pagination
        v-model:current-page="query.pageNo"
        v-model:page-size="query.pageSize"
        :total="total"
        layout="total, prev, pager, next"
        @current-change="fetchList"
      />
    </div>

    <el-dialog v-model="dialogVisible" :title="form.id ? '编辑角色' : '新增角色'" width="440px">
      <el-form :model="form" label-width="80px">
        <el-form-item label="角色名称">
          <el-input v-model="form.name" placeholder="如：运营人员" />
        </el-form-item>
        <el-form-item label="角色标识">
          <el-input v-model="form.code" placeholder="如：operator" />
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

interface RoleItem {
  id: number;
  name: string;
  code: string;
  sort: number;
  status: number;
}

const loading = ref(false);
const submitting = ref(false);
const dialogVisible = ref(false);
const list = ref<RoleItem[]>([]);
const total = ref(0);
const query = reactive({ pageNo: 1, pageSize: 10 });
const form = reactive({ id: 0, name: '', code: '', sort: 0, status: 0 });

async function fetchList() {
  loading.value = true;
  try {
    const res = await request.get<any, { list: RoleItem[]; total: number }>('/system/role/page', { params: query });
    list.value = res.list;
    total.value = res.total;
  } finally {
    loading.value = false;
  }
}

function openDialog(row?: RoleItem) {
  if (row) {
    Object.assign(form, { id: row.id, name: row.name, code: row.code, sort: row.sort, status: row.status });
  } else {
    Object.assign(form, { id: 0, name: '', code: '', sort: 0, status: 0 });
  }
  dialogVisible.value = true;
}

async function handleSubmit() {
  submitting.value = true;
  try {
    if (form.id) {
      await request.put('/system/role/update', form);
      ElMessage.success('更新成功');
    } else {
      const { id: _id, ...payload } = form;
      await request.post('/system/role/create', payload);
      ElMessage.success('创建成功');
    }
    dialogVisible.value = false;
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await request.delete('/system/role/delete', { params: { id } });
  ElMessage.success('删除成功');
  await fetchList();
}

onMounted(() => {
  void fetchList();
});
</script>
