<template>
  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">
    <el-tabs v-model="activeTab" @tab-change="onTabChange">
      <el-tab-pane label="消息通道" name="channels">
        <div v-show="showChannelSearch" class="flex flex-wrap items-center gap-2 mb-4">
          <el-input v-model="channelTable.query.code" placeholder="通道编码" clearable style="width: 170px" @keyup.enter="channelTable.handleSearch" />
          <el-input v-model="channelTable.query.name" placeholder="通道名称" clearable style="width: 170px" @keyup.enter="channelTable.handleSearch" />
          <el-select v-model="channelTable.query.channelType" placeholder="类型" clearable style="width: 130px">
            <el-option label="邮件 (email)" value="email" />
            <el-option label="短信 (sms)" value="sms" />
            <el-option label="Webhook" value="webhook" />
          </el-select>
          <el-button type="primary" @click="channelTable.handleSearch">查询</el-button>
          <el-button @click="channelTable.handleReset">重置</el-button>
        </div>

        <TableToolbar v-model:show-search="showChannelSearch" show-search-toggle @refresh="channelTable.fetchList">
          <el-button v-hasPermi="'infra:message:create'" type="primary" @click="openChannelCreate">新增通道</el-button>
        </TableToolbar>

        <el-table v-loading="channelTable.loading.value" :data="channelTable.list.value" border stripe>
          <el-table-column prop="id" label="ID" width="70" />
          <el-table-column prop="code" label="通道编码" width="160" />
          <el-table-column prop="name" label="通道名称" width="160" />
          <el-table-column prop="channelType" label="通道类型" width="110" />
          <el-table-column prop="provider" label="服务商" width="130" />
          <el-table-column label="加密配置" width="110">
            <template #default="{ row }">
              <el-tag size="small" :type="row.hasConfig ? 'success' : 'info'">
                {{ row.hasConfig ? '已配置' : '无配置' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="90">
            <template #default="{ row }">
              <DictTag type="sys_common_status" :value="row.status" />
            </template>
          </el-table-column>
          <el-table-column prop="remark" label="备注" show-overflow-tooltip />
          <el-table-column label="操作" width="140" fixed="right">
            <template #default="{ row }">
              <el-button v-hasPermi="'infra:message:update'" type="primary" link @click="openChannelEdit(row)">编辑</el-button>
              <el-popconfirm title="确认删除该消息通道？" @confirm="deleteChannel(row.id)">
                <template #reference>
                  <el-button v-hasPermi="'infra:message:delete'" type="danger" link>删除</el-button>
                </template>
              </el-popconfirm>
            </template>
          </el-table-column>
        </el-table>

        <ProPagination
          v-model:page="channelTable.query.pageNo"
          v-model:limit="channelTable.query.pageSize"
          :total="channelTable.total.value"
          @change="channelTable.fetchList"
        />
      </el-tab-pane>

      <el-tab-pane label="消息模板" name="templates">
        <div v-show="showTplSearch" class="flex flex-wrap items-center gap-2 mb-4">
          <el-input v-model="tplTable.query.code" placeholder="模板编码" clearable style="width: 170px" @keyup.enter="tplTable.handleSearch" />
          <el-input v-model="tplTable.query.name" placeholder="模板名称" clearable style="width: 170px" @keyup.enter="tplTable.handleSearch" />
          <el-select v-model="tplTable.query.channelCode" placeholder="绑定通道" clearable style="width: 170px">
            <el-option v-for="c in simpleChannels" :key="c.code" :label="`${c.name} (${c.code})`" :value="c.code" />
          </el-select>
          <el-button type="primary" @click="tplTable.handleSearch">查询</el-button>
          <el-button @click="tplTable.handleReset">重置</el-button>
        </div>

        <TableToolbar v-model:show-search="showTplSearch" show-search-toggle @refresh="tplTable.fetchList">
          <el-button v-hasPermi="'infra:message:create'" type="primary" @click="openTplCreate">新增模板</el-button>
        </TableToolbar>

        <el-table v-loading="tplTable.loading.value" :data="tplTable.list.value" border stripe>
          <el-table-column prop="id" label="ID" width="70" />
          <el-table-column prop="code" label="模板编码" width="160" />
          <el-table-column prop="name" label="模板名称" width="160" />
          <el-table-column prop="channelCode" label="绑定通道" width="150" />
          <el-table-column prop="subject" label="主题" min-width="150" show-overflow-tooltip />
          <el-table-column label="模板变量" min-width="160">
            <template #default="{ row }">
              <el-tag v-for="p in row.params" :key="p" size="small" class="mr-1 mb-1">{{ p }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="90">
            <template #default="{ row }">
              <DictTag type="sys_common_status" :value="row.status" />
            </template>
          </el-table-column>
          <el-table-column label="操作" width="200" fixed="right">
            <template #default="{ row }">
              <el-button v-hasPermi="'infra:message:send'" type="success" link @click="openSendDialog(row)">测试发送</el-button>
              <el-button v-hasPermi="'infra:message:update'" type="primary" link @click="openTplEdit(row)">编辑</el-button>
              <el-popconfirm title="确认删除该消息模板？" @confirm="deleteTpl(row.id)">
                <template #reference>
                  <el-button v-hasPermi="'infra:message:delete'" type="danger" link>删除</el-button>
                </template>
              </el-popconfirm>
            </template>
          </el-table-column>
        </el-table>

        <ProPagination
          v-model:page="tplTable.query.pageNo"
          v-model:limit="tplTable.query.pageSize"
          :total="tplTable.total.value"
          @change="tplTable.fetchList"
        />
      </el-tab-pane>

      <el-tab-pane label="发送日志" name="logs">
        <div v-show="showLogSearch" class="flex flex-wrap items-center gap-2 mb-4">
          <el-select v-model="logTable.query.channelCode" placeholder="消息通道" clearable style="width: 170px">
            <el-option v-for="c in simpleChannels" :key="c.code" :label="`${c.name} (${c.code})`" :value="c.code" />
          </el-select>
          <el-input v-model="logTable.query.templateCode" placeholder="模板编码" clearable style="width: 170px" @keyup.enter="logTable.handleSearch" />
          <el-input v-model="logTable.query.recipient" placeholder="接收人" clearable style="width: 180px" @keyup.enter="logTable.handleSearch" />
          <el-select v-model="logTable.query.status" placeholder="发送结果" clearable style="width: 120px">
            <el-option label="成功" :value="0" />
            <el-option label="失败" :value="1" />
          </el-select>
          <el-button type="primary" @click="logTable.handleSearch">查询</el-button>
          <el-button @click="logTable.handleReset">重置</el-button>
        </div>

        <TableToolbar v-model:show-search="showLogSearch" show-search-toggle @refresh="logTable.fetchList" />

        <el-table v-loading="logTable.loading.value" :data="logTable.list.value" border stripe>
          <el-table-column prop="id" label="ID" width="75" />
          <el-table-column prop="channelCode" label="通道" width="140" />
          <el-table-column prop="templateCode" label="模板" width="140" />
          <el-table-column prop="recipient" label="接收人" width="180" show-overflow-tooltip />
          <el-table-column prop="subject" label="主题" min-width="160" show-overflow-tooltip />
          <el-table-column prop="content" label="发送内容" min-width="200" show-overflow-tooltip />
          <el-table-column label="状态" width="85">
            <template #default="{ row }">
              <el-tag size="small" :type="row.status === 0 ? 'success' : 'danger'">
                {{ row.status === 0 ? '成功' : '失败' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="发送时间" width="170">
            <template #default="{ row }">{{ formatDateTime(row.sendTime) }}</template>
          </el-table-column>
          <el-table-column label="详情" width="75" fixed="right">
            <template #default="{ row }">
              <el-button type="primary" link @click="activeLog = row">查看</el-button>
            </template>
          </el-table-column>
        </el-table>

        <ProPagination
          v-model:page="logTable.query.pageNo"
          v-model:limit="logTable.query.pageSize"
          :total="logTable.total.value"
          @change="logTable.fetchList"
        />
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="channelDialogOpen" :title="channelForm.id ? '编辑消息通道' : '新增消息通道'" width="560px" @closed="channelFormRef?.clearValidate()">
      <el-form ref="channelFormRef" :model="channelForm" :rules="channelRules" label-width="95px">
        <el-form-item label="通道编码" prop="code">
          <el-input v-model="channelForm.code" :disabled="Boolean(channelForm.id)" placeholder="如 smtp_prod / webhook_ops" />
        </el-form-item>
        <el-form-item label="通道名称" prop="name">
          <el-input v-model="channelForm.name" />
        </el-form-item>
        <el-form-item label="通道类型" prop="channelType">
          <el-select v-model="channelForm.channelType" class="w-full">
            <el-option label="邮件 (email)" value="email" />
            <el-option label="短信 (sms)" value="sms" />
            <el-option label="Webhook" value="webhook" />
          </el-select>
        </el-form-item>
        <el-form-item label="服务商" prop="provider">
          <el-select v-model="channelForm.provider" class="w-full">
            <el-option label="模拟通道 (mock)" value="mock" />
            <el-option label="HTTP Webhook (webhook)" value="webhook" />
            <el-option label="SMTP 邮件 (smtp)" value="smtp" />
            <el-option label="阿里云短信 (aliyun_sms)" value="aliyun_sms" />
            <el-option label="腾讯云短信 (tencent_sms)" value="tencent_sms" />
          </el-select>
        </el-form-item>
        <el-form-item label="配置 JSON">
          <div class="w-full">
            <div class="mb-1">
              <el-button size="small" link type="primary" @click="fillChannelConfigTemplate">填充示例配置</el-button>
            </div>
            <el-input
              v-model="channelForm.configJson"
              type="textarea"
              :rows="4"
              :placeholder="channelForm.id ? '留空则保留原加密配置 JSON' : 'JSON 对象，如 {&quot;url&quot;:&quot;https://...&quot;,&quot;secret&quot;:&quot;...&quot;}'"
            />
          </div>
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="channelForm.status">
            <el-radio :value="0">正常</el-radio>
            <el-radio :value="1">停用</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="channelForm.remark" type="textarea" :rows="2" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="channelDialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitChannel">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="tplDialogOpen" :title="tplForm.id ? '编辑消息模板' : '新增消息模板'" width="560px" @closed="tplFormRef?.clearValidate()">
      <el-form ref="tplFormRef" :model="tplForm" :rules="tplRules" label-width="95px">
        <el-form-item label="模板编码" prop="code">
          <el-input v-model="tplForm.code" :disabled="Boolean(tplForm.id)" placeholder="如 order_paid / login_code" />
        </el-form-item>
        <el-form-item label="模板名称" prop="name">
          <el-input v-model="tplForm.name" />
        </el-form-item>
        <el-form-item label="绑定通道" prop="channelCode">
          <el-select v-model="tplForm.channelCode" class="w-full" placeholder="请选择消息通道">
            <el-option v-for="c in simpleChannels" :key="c.code" :label="`${c.name} (${c.code})`" :value="c.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="消息主题">
          <el-input v-model="tplForm.subject" placeholder="支持 ${变量名} 占位符" />
        </el-form-item>
        <el-form-item label="模板内容" prop="content">
          <el-input v-model="tplForm.content" type="textarea" :rows="4" placeholder="支持 ${变量名}，保存时自动提取变量列表" />
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="tplForm.status">
            <el-radio :value="0">正常</el-radio>
            <el-radio :value="1">停用</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="tplForm.remark" type="textarea" :rows="2" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="tplDialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitTpl">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="sendDialogOpen" title="测试发送消息" width="480px">
      <el-form label-width="100px">
        <el-form-item label="模板编码">
          <el-input :model-value="sendForm.templateCode" disabled />
        </el-form-item>
        <el-form-item label="接收人">
          <el-input v-model="sendForm.recipient" placeholder="邮箱 / 手机号 / Webhook 标识" />
        </el-form-item>
        <el-form-item v-for="key in sendForm.paramKeys" :key="key" :label="`参数 ${key}`">
          <el-input v-model="sendForm.params[key]" :placeholder="`请输入 ${key}`" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="sendDialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="sending" @click="submitSend">立即发送</el-button>
      </template>
    </el-dialog>

    <el-drawer :model-value="Boolean(activeLog)" title="发送日志详情" size="520px" @close="activeLog = null">
      <div v-if="activeLog" class="space-y-3 text-sm">
        <div><span class="text-slate-400">消息通道：</span>{{ activeLog.channelCode }} ({{ activeLog.channelType }})</div>
        <div><span class="text-slate-400">消息模板：</span>{{ activeLog.templateCode }}</div>
        <div><span class="text-slate-400">接收人：</span>{{ activeLog.recipient }}</div>
        <div>
          <span class="text-slate-400">发送结果：</span>
          <el-tag size="small" :type="activeLog.status === 0 ? 'success' : 'danger'">
            {{ activeLog.status === 0 ? '成功' : '失败' }}
          </el-tag>
        </div>
        <div><span class="text-slate-400">发送时间：</span>{{ formatDateTime(activeLog.sendTime) }}</div>
        <div v-if="activeLog.errorMsg">
          <div class="text-slate-400 mb-1">错误信息：</div>
          <div class="rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 p-3 text-xs break-all">
            {{ activeLog.errorMsg }}
          </div>
        </div>
        <div>
          <div class="text-slate-400 mb-1">消息主题：</div>
          <div class="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">{{ activeLog.subject || '-' }}</div>
        </div>
        <div>
          <div class="text-slate-400 mb-1">渲染内容：</div>
          <pre class="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-lg text-xs whitespace-pre-wrap break-all">{{ activeLog.content }}</pre>
        </div>
        <div>
          <div class="text-slate-400 mb-1">模板参数：</div>
          <pre class="bg-slate-950 text-slate-100 p-3 rounded-lg text-xs overflow-auto max-h-60">{{ JSON.stringify(activeLog.params ?? {}, null, 2) }}</pre>
        </div>
      </div>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import {
  deleteAdminApiInfraMessageChannelDelete,
  deleteAdminApiInfraMessageTemplateDelete,
  getAdminApiInfraMessageChannelPage,
  getAdminApiInfraMessageChannelSimpleList,
  getAdminApiInfraMessageLogPage,
  getAdminApiInfraMessageTemplatePage,
  postAdminApiInfraMessageChannelCreate,
  postAdminApiInfraMessageSend,
  postAdminApiInfraMessageTemplateCreate,
  putAdminApiInfraMessageChannelUpdate,
  putAdminApiInfraMessageTemplateUpdate,
  unwrapApi,
} from '@/api';
import DictTag from '@/components/DictTag.vue';
import ProPagination from '@/components/ProPagination.vue';
import TableToolbar from '@/components/TableToolbar.vue';
import { useTable } from '@/hooks/useTable';

defineOptions({ name: 'InfraMessage' });

type ChannelType = 'email' | 'sms' | 'webhook';
type ChannelProvider = 'mock' | 'webhook' | 'smtp' | 'aliyun_sms' | 'tencent_sms';

interface ChannelRow {
  id: number;
  code: string;
  name: string;
  channelType: string;
  provider: string;
  hasConfig: boolean;
  configJson: string;
  status: number;
  remark: string;
}

interface TemplateRow {
  id: number;
  code: string;
  name: string;
  channelCode: string;
  subject: string;
  content: string;
  params: string[];
  status: number;
  remark: string;
}

interface LogRow {
  id: number;
  channelCode: string;
  channelType: string;
  templateCode: string;
  recipient: string;
  subject: string;
  content: string;
  params: Record<string, string>;
  status: number;
  errorMsg: string;
  sendTime: string;
}

const activeTab = ref('channels');
const showChannelSearch = ref(true);
const showTplSearch = ref(true);
const showLogSearch = ref(true);
const activeLog = ref<LogRow | null>(null);
const submitting = ref(false);
const sending = ref(false);
const simpleChannels = ref<Array<{ code: string; name: string; channelType: string; provider: string }>>([]);

function formatDateTime(iso?: string) {
  return iso ? iso.replace('T', ' ').slice(0, 19) : '-';
}

const channelTable = useTable<ChannelRow, { code: string; name: string; channelType: ChannelType | '' }>(
  (params, signal) =>
    unwrapApi(
      getAdminApiInfraMessageChannelPage(
        {
          pageNo: params.pageNo,
          pageSize: params.pageSize,
          code: params.code || undefined,
          name: params.name || undefined,
          channelType: params.channelType || undefined,
        },
        { signal }
      )
    ),
  { code: '', name: '', channelType: '' }
);

const tplTable = useTable<TemplateRow, { code: string; name: string; channelCode: string }>(
  (params, signal) =>
    unwrapApi(
      getAdminApiInfraMessageTemplatePage(
        {
          pageNo: params.pageNo,
          pageSize: params.pageSize,
          code: params.code || undefined,
          name: params.name || undefined,
          channelCode: params.channelCode || undefined,
        },
        { signal }
      )
    ),
  { code: '', name: '', channelCode: '' }
);

const logTable = useTable<LogRow, { channelCode: string; templateCode: string; recipient: string; status: number | undefined }>(
  (params, signal) =>
    unwrapApi(
      getAdminApiInfraMessageLogPage(
        {
          pageNo: params.pageNo,
          pageSize: params.pageSize,
          channelCode: params.channelCode || undefined,
          templateCode: params.templateCode || undefined,
          recipient: params.recipient || undefined,
          status: params.status,
        },
        { signal }
      )
    ),
  { channelCode: '', templateCode: '', recipient: '', status: undefined }
);

const channelDialogOpen = ref(false);
const channelFormRef = ref<FormInstance>();
const channelForm = reactive({
  id: 0,
  code: '',
  name: '',
  channelType: 'webhook' as ChannelType,
  provider: 'mock' as ChannelProvider,
  configJson: '',
  status: 0,
  remark: '',
});
const channelRules: FormRules = {
  code: [{ required: true, message: '请输入通道编码', trigger: 'blur' }],
  name: [{ required: true, message: '请输入通道名称', trigger: 'blur' }],
};

const tplDialogOpen = ref(false);
const tplFormRef = ref<FormInstance>();
const tplForm = reactive({
  id: 0,
  code: '',
  name: '',
  channelCode: '',
  subject: '',
  content: '',
  status: 0,
  remark: '',
});
const tplRules: FormRules = {
  code: [{ required: true, message: '请输入模板编码', trigger: 'blur' }],
  name: [{ required: true, message: '请输入模板名称', trigger: 'blur' }],
  channelCode: [{ required: true, message: '请选择绑定通道', trigger: 'change' }],
  content: [{ required: true, message: '请输入模板内容', trigger: 'blur' }],
};

const sendDialogOpen = ref(false);
const sendForm = reactive({
  templateCode: '',
  recipient: '',
  paramKeys: [] as string[],
  params: {} as Record<string, string>,
});

async function loadSimpleChannels() {
  simpleChannels.value = await unwrapApi(getAdminApiInfraMessageChannelSimpleList());
}

function fillChannelConfigTemplate() {
  if (channelForm.provider === 'webhook') {
    channelForm.configJson = JSON.stringify({ url: 'https://hooks.example.com/notify', secret: 'change_me' }, null, 2);
  } else if (channelForm.provider === 'smtp') {
    channelForm.configJson = JSON.stringify(
      { host: 'smtp.example.com', port: 465, secure: true, user: 'noreply@example.com', pass: 'secret', from: 'noreply@example.com' },
      null,
      2
    );
  } else if (channelForm.provider === 'aliyun_sms' || channelForm.provider === 'tencent_sms') {
    channelForm.configJson = JSON.stringify(
      { endpoint: 'https://sms-gateway.example.com/send', signName: 'RuoYi', templateId: 'SMS_001' },
      null,
      2
    );
  } else {
    channelForm.configJson = '';
  }
}

function openChannelCreate() {
  Object.assign(channelForm, {
    id: 0,
    code: '',
    name: '',
    channelType: 'webhook' as ChannelType,
    provider: 'mock' as ChannelProvider,
    configJson: '',
    status: 0,
    remark: '',
  });
  channelDialogOpen.value = true;
}

function openChannelEdit(row: ChannelRow) {
  Object.assign(channelForm, {
    id: row.id,
    code: row.code,
    name: row.name,
    channelType: row.channelType as ChannelType,
    provider: row.provider as ChannelProvider,
    configJson: '',
    status: row.status,
    remark: row.remark,
  });
  channelDialogOpen.value = true;
}

async function submitChannel() {
  const valid = await channelFormRef.value?.validate().catch(() => false);
  if (!valid) return;
  submitting.value = true;
  try {
    if (channelForm.id) {
      await unwrapApi(
        putAdminApiInfraMessageChannelUpdate({
          id: channelForm.id,
          name: channelForm.name,
          channelType: channelForm.channelType,
          provider: channelForm.provider,
          ...(channelForm.configJson.trim() ? { configJson: channelForm.configJson.trim() } : {}),
          status: channelForm.status,
          remark: channelForm.remark,
        })
      );
      ElMessage.success('通道已更新');
    } else {
      await unwrapApi(
        postAdminApiInfraMessageChannelCreate({
          code: channelForm.code,
          name: channelForm.name,
          channelType: channelForm.channelType,
          provider: channelForm.provider,
          configJson: channelForm.configJson.trim(),
          status: channelForm.status,
          remark: channelForm.remark,
        })
      );
      ElMessage.success('通道已创建');
    }
    channelDialogOpen.value = false;
    await channelTable.fetchList();
    await loadSimpleChannels();
  } finally {
    submitting.value = false;
  }
}

async function deleteChannel(id: number) {
  await unwrapApi(deleteAdminApiInfraMessageChannelDelete({ id }));
  ElMessage.success('删除成功');
  channelTable.afterDelete();
  await loadSimpleChannels();
}

async function openTplCreate() {
  await loadSimpleChannels();
  Object.assign(tplForm, {
    id: 0,
    code: '',
    name: '',
    channelCode: simpleChannels.value[0]?.code ?? '',
    subject: '',
    content: '',
    status: 0,
    remark: '',
  });
  tplDialogOpen.value = true;
}

async function openTplEdit(row: TemplateRow) {
  await loadSimpleChannels();
  Object.assign(tplForm, {
    id: row.id,
    code: row.code,
    name: row.name,
    channelCode: row.channelCode,
    subject: row.subject,
    content: row.content,
    status: row.status,
    remark: row.remark,
  });
  tplDialogOpen.value = true;
}

async function submitTpl() {
  const valid = await tplFormRef.value?.validate().catch(() => false);
  if (!valid) return;
  submitting.value = true;
  try {
    if (tplForm.id) {
      await unwrapApi(
        putAdminApiInfraMessageTemplateUpdate({
          id: tplForm.id,
          name: tplForm.name,
          channelCode: tplForm.channelCode,
          subject: tplForm.subject,
          content: tplForm.content,
          status: tplForm.status,
          remark: tplForm.remark,
        })
      );
      ElMessage.success('模板已更新');
    } else {
      await unwrapApi(
        postAdminApiInfraMessageTemplateCreate({
          code: tplForm.code,
          name: tplForm.name,
          channelCode: tplForm.channelCode,
          subject: tplForm.subject,
          content: tplForm.content,
          status: tplForm.status,
          remark: tplForm.remark,
        })
      );
      ElMessage.success('模板已创建');
    }
    tplDialogOpen.value = false;
    await tplTable.fetchList();
  } finally {
    submitting.value = false;
  }
}

async function deleteTpl(id: number) {
  await unwrapApi(deleteAdminApiInfraMessageTemplateDelete({ id }));
  ElMessage.success('删除成功');
  tplTable.afterDelete();
}

function openSendDialog(row: TemplateRow) {
  sendForm.templateCode = row.code;
  sendForm.recipient = '';
  sendForm.paramKeys = [...(row.params ?? [])];
  sendForm.params = {};
  for (const key of sendForm.paramKeys) {
    sendForm.params[key] = '';
  }
  sendDialogOpen.value = true;
}

async function submitSend() {
  if (!sendForm.recipient.trim()) {
    ElMessage.warning('请输入接收人');
    return;
  }
  sending.value = true;
  try {
    const res = await unwrapApi(
      postAdminApiInfraMessageSend({
        templateCode: sendForm.templateCode,
        recipient: sendForm.recipient.trim(),
        params: sendForm.params,
      })
    );
    if (res.status === 0) {
      ElMessage.success('消息已发送并写入日志');
    } else {
      ElMessage.warning(`发送失败: ${res.errorMsg}`);
    }
    sendDialogOpen.value = false;
    activeTab.value = 'logs';
    await logTable.fetchList();
  } finally {
    sending.value = false;
  }
}

function onTabChange(name: string | number) {
  if (name === 'channels') void channelTable.fetchList();
  else if (name === 'templates') void tplTable.fetchList();
  else if (name === 'logs') void logTable.fetchList();
}

onMounted(() => {
  void channelTable.fetchList();
  void loadSimpleChannels();
});
</script>
