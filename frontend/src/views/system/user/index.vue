<template>
  <el-card shadow="never">
    <div class="flex items-center justify-between mb-4">
      <div class="flex items-center gap-2">
        <el-input
          v-model="query.username"
          placeholder="按用户名搜索"
          clearable
          class="w-60"
          @keyup.enter="fetchList"
        />
        <el-button type="primary" @click="fetchList">查询</el-button>
      </div>
      <el-button type="success" @click="dialogVisible = true">新增用户</el-button>
    </div>

    <el-table :data="list" v-loading="loading" border stripe>
      <el-table-column prop="id" label="ID" width="80" />
      <el-table-column prop="username" label="用户名" />
      <el-table-column prop="nickname" label="昵称" />
      <el-table-column prop="mobile" label="手机号" />
      <el-table-column prop="email" label="邮箱" />
      <el-table-column label="操作" width="120" fixed="right">
        <template #default="{ row }">
          <el-popconfirm title="确认删除该用户？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button type="danger" link :disabled="row.username === 'admin'">删除</el-button>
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

    <el-dialog v-model="dialogVisible" title="新增用户" width="440px">
      <el-form :model="createForm" label-width="80px">
        <el-form-item label="用户名">
          <el-input v-model="createForm.username" />
        </el-form-item>
        <el-form-item label="昵称">
          <el-input v-model="createForm.nickname" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input v-model="createForm.password" type="password" show-password />
        </el-form-item>
        <el-form-item label="手机号">
          <el-input v-model="createForm.mobile" />
        </el-form-item>
        <el-form-item label="邮箱">
          <el-input v-model="createForm.email" />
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

interface UserItem {
  id: number;
  username: string;
  nickname: string;
  mobile: string;
  email: string;
}

const loading = ref(false);
const submitting = ref(false);
const dialogVisible = ref(false);
const list = ref<UserItem[]>([]);
const total = ref(0);

const query = reactive({ pageNo: 1, pageSize: 10, username: '' });
const createForm = reactive({ username: '', nickname: '', password: '', mobile: '', email: '' });

async function fetchList() {
  loading.value = true;
  try {
    const res = await request.get<any, { list: UserItem[]; total: number }>('/system/user/page', {
      params: query,
    });
    list.value = res.list;
    total.value = res.total;
  } finally {
    loading.value = false;
  }
}

async function handleCreate() {
  submitting.value = true;
  try {
    await request.post('/system/user/create', createForm);
    ElMessage.success('创建成功');
    dialogVisible.value = false;
    Object.assign(createForm, { username: '', nickname: '', password: '', mobile: '', email: '' });
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await request.delete('/system/user/delete', { params: { id } });
  ElMessage.success('删除成功');
  await fetchList();
}

onMounted(() => {
  void fetchList();
});
</script>
