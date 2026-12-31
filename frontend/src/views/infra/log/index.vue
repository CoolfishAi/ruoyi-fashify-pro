<template>
  <el-card shadow="never">
    <div class="flex items-center justify-between mb-4">
      <span class="font-medium text-slate-700">操作日志</span>
      <el-button type="primary" @click="fetchList">刷新</el-button>
    </div>

    <el-table :data="list" v-loading="loading" border stripe>
      <el-table-column prop="id" label="ID" width="80" />
      <el-table-column prop="module" label="模块" width="120" />
      <el-table-column prop="method" label="方法" width="90" />
      <el-table-column prop="url" label="请求地址" min-width="200" />
      <el-table-column prop="duration" label="耗时(ms)" width="100" />
      <el-table-column prop="resultCode" label="结果码" width="90" />
      <el-table-column prop="createTime" label="操作时间" min-width="170" />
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
  </el-card>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import request from '@/utils/request';

interface LogItem {
  id: number;
  module: string;
  method: string;
  url: string;
  duration: number;
  resultCode: number;
  createTime: string;
}

const loading = ref(false);
const list = ref<LogItem[]>([]);
const total = ref(0);
const query = reactive({ pageNo: 1, pageSize: 10 });

async function fetchList() {
  loading.value = true;
  try {
    const res = await request.get<any, { list: LogItem[]; total: number }>('/infra/log/page', { params: query });
    list.value = res.list;
    total.value = res.total;
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void fetchList();
});
</script>
