<template>
  <el-card shadow="never">
    <div class="flex items-center justify-between mb-4">
      <span class="font-medium text-slate-700">租户管理</span>
      <div class="flex gap-2">
        <el-button @click="fetchList">刷新</el-button>
        <el-button type="primary" @click="dialogVisible = true">新增租户</el-button>
      </div>
    </div>

    <el-table :data="list" v-loading="loading" border stripe>
      <el-table-column prop="id" label="租户编号" width="100" />
      <el-table-column prop="name" label="租户名称" />
      <el-table-column prop="accountCount" label="账号额度" width="120" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag :type="row.status === 0 ? 'success' : 'danger'">
            {{ row.status === 0 ? '正常' : '停用' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="120" fixed="right">
        <template #default="{ row }">
          <el-popconfirm title="确认删除该租户？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button type="danger" link :disabled="row.id === 1">删除</el-button>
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

    <el-dialog v-model="dialogVisible" title="新增租户" width="440px">
      <el-form :model="form" label-width="80px">
        <el-form-item label="租户名称">
          <el-input v-model="form.name" placeholder="如：演示租户" />
        </el-form-item>
        <el-form-item label="账号额度">
          <el-input-number v-model="form.accountCount" :min="1" />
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
        <el-button type="primary" :loading="submitting" @click="handleCreate">确定</el-button>
      </template>
    </el-dialog>
  </el-card>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import request from '@/utils/request';

interface TenantItem {
  id: number;
  name: string;
  accountCount: number;
  status: number;
}

const loading = ref(false);
const submitting = ref(false);
const dialogVisible = ref(false);
const list = ref<TenantItem[]>([]);
const total = ref(0);
const query = reactive({ pageNo: 1, pageSize: 10 });
const form = reactive({ name: '', accountCount: 100, status: 0 });

async function fetchList() {
  loading.value = true;
  try {
    const res = await request.get<any, { list: TenantItem[]; total: number }>('/system/tenant/page', { params: query });
    list.value = res.list;
    total.value = res.total;
  } finally {
    loading.value = false;
  }
}

async function handleCreate() {
  submitting.value = true;
  try {
    await request.post('/system/tenant/create', form);
    ElMessage.success('创建成功');
    dialogVisible.value = false;
    Object.assign(form, { name: '', accountCount: 100, status: 0 });
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await request.delete('/system/tenant/delete', { params: { id } });
  ElMessage.success('删除成功');
  await fetchList();
}

onMounted(() => {
  void fetchList();
});
</script>
