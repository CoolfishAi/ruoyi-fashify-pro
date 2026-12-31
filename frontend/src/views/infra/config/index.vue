<template>
  <el-card shadow="never">
    <div class="flex items-center justify-between mb-4">
      <span class="font-medium text-slate-700">参数配置</span>
      <div class="flex gap-2">
        <el-button @click="fetchList">刷新</el-button>
        <el-button type="primary" @click="dialogVisible = true">新增参数</el-button>
      </div>
    </div>

    <el-table :data="list" v-loading="loading" border stripe>
      <el-table-column prop="id" label="ID" width="80" />
      <el-table-column prop="category" label="分类" width="120" />
      <el-table-column prop="name" label="参数名称" />
      <el-table-column prop="key" label="参数键名" />
      <el-table-column prop="value" label="参数键值" />
      <el-table-column label="操作" width="120" fixed="right">
        <template #default="{ row }">
          <el-popconfirm title="确认删除该参数？" @confirm="handleDelete(row.id)">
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

    <el-dialog v-model="dialogVisible" title="新增参数" width="440px">
      <el-form :model="form" label-width="80px">
        <el-form-item label="分类">
          <el-input v-model="form.category" placeholder="如：system" />
        </el-form-item>
        <el-form-item label="参数名称">
          <el-input v-model="form.name" placeholder="如：站点标题" />
        </el-form-item>
        <el-form-item label="参数键名">
          <el-input v-model="form.key" placeholder="如：sys.site.title" />
        </el-form-item>
        <el-form-item label="参数键值">
          <el-input v-model="form.value" placeholder="如：RuoYi-Fastify-Pro" />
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

interface ConfigItem {
  id: number;
  category: string;
  name: string;
  key: string;
  value: string;
}

const loading = ref(false);
const submitting = ref(false);
const dialogVisible = ref(false);
const list = ref<ConfigItem[]>([]);
const total = ref(0);
const query = reactive({ pageNo: 1, pageSize: 10 });
const form = reactive({ category: 'system', name: '', key: '', value: '' });

async function fetchList() {
  loading.value = true;
  try {
    const res = await request.get<any, { list: ConfigItem[]; total: number }>('/infra/config/page', { params: query });
    list.value = res.list;
    total.value = res.total;
  } finally {
    loading.value = false;
  }
}

async function handleCreate() {
  submitting.value = true;
  try {
    await request.post('/infra/config/create', form);
    ElMessage.success('创建成功');
    dialogVisible.value = false;
    Object.assign(form, { category: 'system', name: '', key: '', value: '' });
    await fetchList();
  } finally {
    submitting.value = false;
  }
}

async function handleDelete(id: number) {
  await request.delete('/infra/config/delete', { params: { id } });
  ElMessage.success('删除成功');
  await fetchList();
}

onMounted(() => {
  void fetchList();
});
</script>
