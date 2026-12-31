<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <el-input v-model="query.username" placeholder="按用户名筛选" clearable style="width: 200px" @keyup.enter="handleSearch" />
      <el-button type="primary" @click="handleSearch">查询</el-button>
      <el-button @click="handleReset">重置</el-button>
    </div>

    <TableToolbar @refresh="fetchList">
      <span class="text-sm text-slate-500">当前活跃会话数：{{ total }}</span>
    </TableToolbar>

    <el-table v-loading="loading" :data="list" border stripe>
      <el-table-column prop="jti" label="会话 ID" width="160" show-overflow-tooltip />
      <el-table-column prop="username" label="用户名" width="120" />
      <el-table-column prop="nickname" label="昵称" width="120" />
      <el-table-column prop="tenantId" label="租户ID" width="85" />
      <el-table-column prop="ip" label="登录 IP" width="135" />
      <el-table-column prop="userAgent" label="客户端" show-overflow-tooltip />
      <el-table-column label="登录时间" width="175">
        <template #default="{ row }">{{ row.loginTime.replace('T', ' ').slice(0, 19) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="100" fixed="right">
        <template #default="{ row }">
          <el-popconfirm title="确认强制下线该会话？" @confirm="forceLogout(row.jti)">
            <template #reference>
              <el-button v-hasPermi="'system:online:delete'" type="danger" link>强退</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <ProPagination v-model:page="query.pageNo" v-model:limit="query.pageSize" :total="total" @change="fetchList" />
  </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { deleteAdminApiSystemOnlineForceLogout, getAdminApiSystemOnlinePage, unwrapApi } from '@/api';
import ProPagination from '@/components/ProPagination.vue';
import TableToolbar from '@/components/TableToolbar.vue';
import { useTable } from '@/hooks/useTable';

defineOptions({ name: 'SystemOnline' });

interface OnlineSession {
  jti: string;
  userId: number;
  username: string;
  nickname: string;
  tenantId: number;
  ip: string;
  userAgent: string;
  loginTime: string;
}

const { loading, list, total, query, fetchList, handleSearch, handleReset, afterDelete } = useTable<
  OnlineSession,
  { username: string }
>(
  (params, signal) =>
    unwrapApi(
      getAdminApiSystemOnlinePage(
        { pageNo: params.pageNo, pageSize: params.pageSize, username: params.username || undefined },
        { signal }
      )
    ),
  { username: '' }
);

async function forceLogout(jti: string) {
  await unwrapApi(deleteAdminApiSystemOnlineForceLogout({ jti }));
  ElMessage.success('已强制下线');
  afterDelete();
}

onMounted(() => {
  void fetchList();
});
</script>
