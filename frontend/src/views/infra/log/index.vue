<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <el-tabs v-model="activeTab">
      <el-tab-pane label="操作日志" name="operate">
        <div class="flex flex-wrap items-center gap-2 mb-4">
          <el-input v-model="opTable.query.module" placeholder="模块名" clearable style="width: 160px" @keyup.enter="opTable.handleSearch" />
          <el-input v-model="opTable.query.username" placeholder="操作人" clearable style="width: 150px" @keyup.enter="opTable.handleSearch" />
          <el-select v-model="opTable.query.method" placeholder="请求方法" clearable style="width: 120px">
            <el-option label="POST" value="POST" />
            <el-option label="PUT" value="PUT" />
            <el-option label="DELETE" value="DELETE" />
          </el-select>
          <el-button type="primary" @click="opTable.handleSearch">查询</el-button>
          <el-button @click="opTable.handleReset">重置</el-button>
        </div>

        <TableToolbar @refresh="opTable.fetchList">
          <el-button v-hasPermi="'infra:log:export'" @click="exportOperateLogs">导出 Excel</el-button>
        </TableToolbar>

        <el-table v-loading="opTable.loading.value" :data="opTable.list.value" border stripe>
          <el-table-column prop="id" label="ID" width="75" />
          <el-table-column prop="username" label="操作人" width="110" />
          <el-table-column prop="module" label="模块" width="140" />
          <el-table-column label="方法" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="row.method === 'DELETE' ? 'danger' : row.method === 'POST' ? 'success' : 'warning'">
                {{ row.method }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="url" label="请求地址" show-overflow-tooltip />
          <el-table-column prop="ip" label="IP" width="130" />
          <el-table-column label="结果" width="85">
            <template #default="{ row }">
              <el-tag size="small" :type="row.resultCode === 0 ? 'success' : 'danger'">
                {{ row.resultCode === 0 ? '成功' : row.resultCode }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="耗时" width="85">
            <template #default="{ row }">{{ row.duration }}ms</template>
          </el-table-column>
          <el-table-column label="时间" width="165">
            <template #default="{ row }">{{ row.createTime.replace('T', ' ').slice(0, 19) }}</template>
          </el-table-column>
          <el-table-column label="详情" width="75" fixed="right">
            <template #default="{ row }">
              <el-button type="primary" link @click="activeLog = row">查看</el-button>
            </template>
          </el-table-column>
        </el-table>

        <ProPagination
          v-model:page="opTable.query.pageNo"
          v-model:limit="opTable.query.pageSize"
          :total="opTable.total.value"
          @change="opTable.fetchList"
        />
      </el-tab-pane>

      <el-tab-pane label="登录日志" name="login">
        <div class="flex flex-wrap items-center gap-2 mb-4">
          <el-input v-model="loginTable.query.username" placeholder="用户名" clearable style="width: 180px" @keyup.enter="loginTable.handleSearch" />
          <el-button type="primary" @click="loginTable.handleSearch">查询</el-button>
          <el-button @click="loginTable.handleReset">重置</el-button>
        </div>

        <TableToolbar @refresh="loginTable.fetchList">
          <el-button v-hasPermi="'infra:log:export'" @click="exportLoginLogs">导出 Excel</el-button>
        </TableToolbar>

        <el-table v-loading="loginTable.loading.value" :data="loginTable.list.value" border stripe>
          <el-table-column prop="id" label="ID" width="75" />
          <el-table-column prop="username" label="用户名" width="130" />
          <el-table-column label="结果" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="row.result === 0 ? 'success' : 'danger'">
                {{ row.result === 0 ? '成功' : '失败' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="message" label="说明" width="180" />
          <el-table-column prop="ip" label="IP" width="135" />
          <el-table-column prop="userAgent" label="User-Agent" show-overflow-tooltip />
          <el-table-column label="时间" width="170">
            <template #default="{ row }">{{ row.createTime.replace('T', ' ').slice(0, 19) }}</template>
          </el-table-column>
        </el-table>

        <ProPagination
          v-model:page="loginTable.query.pageNo"
          v-model:limit="loginTable.query.pageSize"
          :total="loginTable.total.value"
          @change="loginTable.fetchList"
        />
      </el-tab-pane>
    </el-tabs>

    <el-drawer :model-value="Boolean(activeLog)" title="操作日志详情" size="520px" @close="activeLog = null">
      <div v-if="activeLog" class="space-y-3 text-sm">
        <div><span class="text-slate-400">操作人：</span>{{ activeLog.username }}</div>
        <div><span class="text-slate-400">请求：</span>{{ activeLog.method }} {{ activeLog.url }}</div>
        <div><span class="text-slate-400">IP / 耗时：</span>{{ activeLog.ip }} / {{ activeLog.duration }}ms</div>
        <div><span class="text-slate-400">User-Agent：</span>{{ activeLog.userAgent }}</div>
        <div>
          <div class="text-slate-400 mb-1">脱敏请求参数：</div>
          <pre class="bg-slate-950 text-slate-100 p-3 rounded-lg text-xs overflow-auto max-h-96">{{ formatJson(activeLog.detail) }}</pre>
        </div>
      </div>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { getAdminApiInfraLogLoginPage, getAdminApiInfraLogPage, unwrapApi } from '@/api';
import ProPagination from '@/components/ProPagination.vue';
import TableToolbar from '@/components/TableToolbar.vue';
import { useTable } from '@/hooks/useTable';
import { downloadBlob } from '@/utils/request';

defineOptions({ name: 'InfraLog' });

interface OperateLogRow {
  id: number;
  username: string;
  module: string;
  method: string;
  url: string;
  ip: string;
  userAgent: string;
  duration: number;
  resultCode: number;
  detail: string;
  createTime: string;
}

interface LoginLogRow {
  id: number;
  username: string;
  result: number;
  message: string;
  ip: string;
  userAgent: string;
  createTime: string;
}

const activeTab = ref('operate');
const activeLog = ref<OperateLogRow | null>(null);

const opTable = useTable<OperateLogRow, { module: string; username: string; method: string }>(
  (params, signal) =>
    unwrapApi(
      getAdminApiInfraLogPage(
        {
          pageNo: params.pageNo,
          pageSize: params.pageSize,
          module: params.module || undefined,
          username: params.username || undefined,
          method: params.method || undefined,
        },
        { signal }
      )
    ),
  { module: '', username: '', method: '' }
);

const loginTable = useTable<LoginLogRow, { username: string }>(
  (params, signal) =>
    unwrapApi(
      getAdminApiInfraLogLoginPage(
        { pageNo: params.pageNo, pageSize: params.pageSize, username: params.username || undefined },
        { signal }
      )
    ),
  { username: '' }
);

function formatJson(raw: string) {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function exportOperateLogs() {
  void downloadBlob(
    '/infra/log/export',
    {
      module: opTable.query.module || undefined,
      username: opTable.query.username || undefined,
      method: opTable.query.method || undefined,
    },
    'operate-logs.xlsx'
  );
}

function exportLoginLogs() {
  void downloadBlob('/infra/log/login-export', { username: loginTable.query.username || undefined }, 'login-logs.xlsx');
}

onMounted(() => {
  void opTable.fetchList();
  void loginTable.fetchList();
});
</script>
