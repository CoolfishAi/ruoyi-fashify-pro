<template>
  <el-card shadow="never">
    <div class="flex items-center justify-between mb-4">
      <span class="font-medium text-slate-700">字典类型管理</span>
      <div class="flex gap-2">
        <el-button @click="fetchList">刷新</el-button>
        <el-button type="primary" @click="dialogVisible = true">新增字典</el-button>
      </div>
    </div>

    <el-table :data="list" v-loading="loading" border stripe>
      <el-table-column prop="id" label="ID" width="80" />
      <el-table-column prop="name" label="字典名称" />
      <el-table-column prop="type" label="字典类型" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag :type="row.status === 0 ? 'success' : 'danger'">
            {{ row.status === 0 ? '正常' : '停用' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="120" fixed="right">
        <template #default="{ row }">
          <el-popconfirm title="确认删除该字典？" @confirm="handleDelete(row.id)">
            <template #reference>
              <el-button type="danger" link>删除</el-button>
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

    <el-dialog v-model="dialogVisible" title="新增字典" width="440px">
      <el-form :model="form" label-width="80px">
        <el-form-item label="字典名称">
          <el-input v-model="form.name" placeholder="如：通用状态" />
        </el-form-item>
        <el-form-item label="字典类型">
          <el-input v-model="form.type" placeholder="如：common_status" />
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

interface DictTypeItem {
  id: number;
  name: string;
  type: string;
  status: number;
}

const loading = ref(false);
const submitting = ref(false);
const dialogVisible = ref(false);
const list = ref<DictTypeItem[]>([]);
const total = ref(0);
const query = reactive({ pageNo: 1, pageSize: 10 });
const form = reactive({ name: '', type: '', status: 0 });

async function fetchList() {
  loading.value = true;
  try {
    const res = await request.get<any, { list: DictTypeItem[]; total: number }>('/system/dict/type/page', {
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
    await request.post('/system/dict/type/create', form);
    ElMessage.success('创建成功');
    dialogVisible.value = false;
    Object.assign(form, { name: '', type: '', status: 0 });
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await request.delete('/system/dict/type/delete', { params: { id } });
  ElMessage.success('删除成功');
  await fetchList();
}

onMounted(() => {
  void fetchList();
});
</script>
