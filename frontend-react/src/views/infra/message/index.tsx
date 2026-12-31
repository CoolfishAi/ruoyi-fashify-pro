import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { ProTable, type ActionType, type ProColumns } from '@ant-design/pro-components';
import {
  Button,
  Card,
  Drawer,
  Form,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Select,
  Tabs,
  Tag,
} from 'antd';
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
import type { GetAdminApiInfraMessageChannelPage200DataListItem } from '@/api/generated/model/getAdminApiInfraMessageChannelPage200DataListItem';
import type { GetAdminApiInfraMessageChannelSimpleList200DataItem } from '@/api/generated/model/getAdminApiInfraMessageChannelSimpleList200DataItem';
import type { GetAdminApiInfraMessageLogPage200DataListItem } from '@/api/generated/model/getAdminApiInfraMessageLogPage200DataListItem';
import type { GetAdminApiInfraMessageTemplatePage200DataListItem } from '@/api/generated/model/getAdminApiInfraMessageTemplatePage200DataListItem';
import { DictTag } from '@/components/DictTag';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';
import { formatDateTime } from '@/utils/format';

type ChannelType = 'email' | 'sms' | 'webhook';
type ChannelProvider = 'mock' | 'webhook' | 'smtp' | 'aliyun_sms' | 'tencent_sms';

type ChannelRow = GetAdminApiInfraMessageChannelPage200DataListItem;
type TemplateRow = GetAdminApiInfraMessageTemplatePage200DataListItem;
type LogRow = GetAdminApiInfraMessageLogPage200DataListItem;
type SimpleChannel = GetAdminApiInfraMessageChannelSimpleList200DataItem;

type ChannelSearchParams = {
  code?: string;
  name?: string;
  channelType?: ChannelType;
};

type TemplateSearchParams = {
  code?: string;
  name?: string;
  channelCode?: string;
};

type LogSearchParams = {
  channelCode?: string;
  templateCode?: string;
  recipient?: string;
  status?: number;
};

interface ChannelFormValues {
  code: string;
  name: string;
  channelType: ChannelType;
  provider: ChannelProvider;
  configJson: string;
  status: number;
  remark: string;
}

interface TemplateFormValues {
  code: string;
  name: string;
  channelCode: string;
  subject: string;
  content: string;
  status: number;
  remark: string;
}

interface SendFormValues {
  recipient: string;
  params: Record<string, string>;
}

const CHANNEL_TYPE_OPTIONS: Array<{ label: string; value: ChannelType }> = [
  { label: '邮件 (email)', value: 'email' },
  { label: '短信 (sms)', value: 'sms' },
  { label: 'Webhook', value: 'webhook' },
];

const PROVIDER_OPTIONS: Array<{ label: string; value: ChannelProvider }> = [
  { label: '模拟通道 (mock)', value: 'mock' },
  { label: 'HTTP Webhook (webhook)', value: 'webhook' },
  { label: 'SMTP 邮件 (smtp)', value: 'smtp' },
  { label: '阿里云短信 (aliyun_sms)', value: 'aliyun_sms' },
  { label: '腾讯云短信 (tencent_sms)', value: 'tencent_sms' },
];

const STATUS_OPTIONS = [
  { label: '正常', value: 0 },
  { label: '停用', value: 1 },
];

const INITIAL_CHANNEL_FORM: ChannelFormValues = {
  code: '',
  name: '',
  channelType: 'webhook',
  provider: 'mock',
  configJson: '',
  status: 0,
  remark: '',
};

const INITIAL_TEMPLATE_FORM: TemplateFormValues = {
  code: '',
  name: '',
  channelCode: '',
  subject: '',
  content: '',
  status: 0,
  remark: '',
};

interface ChannelFormContentProps {
  isEdit: boolean;
  initialValues: ChannelFormValues;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: ChannelFormValues) => Promise<void>;
}

function ChannelFormContent({
  isEdit,
  initialValues,
  submitting,
  onCancel,
  onSubmit,
}: ChannelFormContentProps) {
  const [form] = Form.useForm<ChannelFormValues>();

  const fillConfigTemplate = () => {
    const provider = form.getFieldValue('provider') as ChannelProvider | undefined;
    if (provider === 'webhook') {
      form.setFieldValue(
        'configJson',
        JSON.stringify({ url: 'https://hooks.example.com/notify', secret: 'change_me' }, null, 2)
      );
    } else if (provider === 'smtp') {
      form.setFieldValue(
        'configJson',
        JSON.stringify(
          {
            host: 'smtp.example.com',
            port: 465,
            secure: true,
            user: 'noreply@example.com',
            pass: 'secret',
            from: 'noreply@example.com',
          },
          null,
          2
        )
      );
    } else if (provider === 'aliyun_sms' || provider === 'tencent_sms') {
      form.setFieldValue(
        'configJson',
        JSON.stringify(
          {
            endpoint: 'https://sms-gateway.example.com/send',
            signName: 'RuoYi',
            templateId: 'SMS_001',
          },
          null,
          2
        )
      );
    } else {
      form.setFieldValue('configJson', '');
    }
  };

  return (
    <Form<ChannelFormValues>
      form={form}
      labelCol={{ span: 5 }}
      wrapperCol={{ span: 19 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item
        label="通道编码"
        name="code"
        rules={[{ required: true, whitespace: true, message: '请输入通道编码' }]}
      >
        <Input disabled={isEdit} placeholder="如 smtp_prod / webhook_ops" />
      </Form.Item>
      <Form.Item
        label="通道名称"
        name="name"
        rules={[{ required: true, whitespace: true, message: '请输入通道名称' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="通道类型"
        name="channelType"
        rules={[{ required: true, message: '请选择通道类型' }]}
      >
        <Select options={CHANNEL_TYPE_OPTIONS} />
      </Form.Item>
      <Form.Item
        label="服务商"
        name="provider"
        rules={[{ required: true, message: '请选择服务商' }]}
      >
        <Select options={PROVIDER_OPTIONS} />
      </Form.Item>
      <Form.Item label="配置 JSON">
        <div className="mb-1">
          <Button type="link" size="small" className="!px-0" onClick={fillConfigTemplate}>
            填充示例配置
          </Button>
        </div>
        <Form.Item name="configJson" noStyle>
          <Input.TextArea
            rows={4}
            placeholder={
              isEdit
                ? '留空则保留原加密配置 JSON'
                : 'JSON 对象，如 {"url":"https://...","secret":"..."}'
            }
          />
        </Form.Item>
      </Form.Item>
      <Form.Item label="状态" name="status">
        <Radio.Group options={STATUS_OPTIONS} />
      </Form.Item>
      <Form.Item label="备注" name="remark">
        <Input.TextArea rows={2} />
      </Form.Item>
      <div className="flex justify-end gap-2 mt-6">
        <Button onClick={onCancel}>取消</Button>
        <Button type="primary" htmlType="submit" loading={submitting}>
          保存
        </Button>
      </div>
    </Form>
  );
}

interface TemplateFormContentProps {
  isEdit: boolean;
  initialValues: TemplateFormValues;
  simpleChannels: SimpleChannel[];
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: TemplateFormValues) => Promise<void>;
}

function TemplateFormContent({
  isEdit,
  initialValues,
  simpleChannels,
  submitting,
  onCancel,
  onSubmit,
}: TemplateFormContentProps) {
  const [form] = Form.useForm<TemplateFormValues>();

  const channelOptions = useMemo(
    () =>
      simpleChannels.map((c) => ({
        label: `${c.name} (${c.code})`,
        value: c.code,
      })),
    [simpleChannels]
  );

  return (
    <Form<TemplateFormValues>
      form={form}
      labelCol={{ span: 5 }}
      wrapperCol={{ span: 19 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item
        label="模板编码"
        name="code"
        rules={[{ required: true, whitespace: true, message: '请输入模板编码' }]}
      >
        <Input disabled={isEdit} placeholder="如 order_paid / login_code" />
      </Form.Item>
      <Form.Item
        label="模板名称"
        name="name"
        rules={[{ required: true, whitespace: true, message: '请输入模板名称' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="绑定通道"
        name="channelCode"
        rules={[{ required: true, message: '请选择绑定通道' }]}
      >
        <Select options={channelOptions} placeholder="请选择消息通道" />
      </Form.Item>
      <Form.Item label="消息主题" name="subject">
        <Input placeholder="支持 ${变量名} 占位符" />
      </Form.Item>
      <Form.Item
        label="模板内容"
        name="content"
        rules={[{ required: true, whitespace: true, message: '请输入模板内容' }]}
      >
        <Input.TextArea rows={4} placeholder="支持 ${变量名}，保存时自动提取变量列表" />
      </Form.Item>
      <Form.Item label="状态" name="status">
        <Radio.Group options={STATUS_OPTIONS} />
      </Form.Item>
      <Form.Item label="备注" name="remark">
        <Input.TextArea rows={2} />
      </Form.Item>
      <div className="flex justify-end gap-2 mt-6">
        <Button onClick={onCancel}>取消</Button>
        <Button type="primary" htmlType="submit" loading={submitting}>
          保存
        </Button>
      </div>
    </Form>
  );
}

interface SendFormContentProps {
  templateCode: string;
  paramKeys: string[];
  sending: boolean;
  onCancel: () => void;
  onSubmit: (values: SendFormValues) => Promise<void>;
}

function SendFormContent({
  templateCode,
  paramKeys,
  sending,
  onCancel,
  onSubmit,
}: SendFormContentProps) {
  const [form] = Form.useForm<SendFormValues>();

  const initialParams = useMemo(() => {
    const map: Record<string, string> = {};
    for (const key of paramKeys) {
      map[key] = '';
    }
    return map;
  }, [paramKeys]);

  const handleFinish = (values: SendFormValues) => {
    if (!values.recipient?.trim()) {
      getFeedback().message.warning('请输入接收人');
      return;
    }
    void onSubmit(values);
  };

  return (
    <Form<SendFormValues>
      form={form}
      labelCol={{ span: 6 }}
      wrapperCol={{ span: 18 }}
      initialValues={{ recipient: '', params: initialParams }}
      preserve={false}
      onFinish={handleFinish}
      className="mt-4"
    >
      <Form.Item label="模板编码">
        <Input value={templateCode} disabled />
      </Form.Item>
      <Form.Item label="接收人" name="recipient">
        <Input placeholder="邮箱 / 手机号 / Webhook 标识" />
      </Form.Item>
      {paramKeys.map((key) => (
        <Form.Item key={key} label={`参数 ${key}`} name={['params', key]}>
          <Input placeholder={`请输入 ${key}`} />
        </Form.Item>
      ))}
      <div className="flex justify-end gap-2 mt-6">
        <Button onClick={onCancel}>取消</Button>
        <Button type="primary" htmlType="submit" loading={sending}>
          立即发送
        </Button>
      </div>
    </Form>
  );
}

export default function InfraMessagePage() {
  const channelActionRef = useRef<ActionType | undefined>(undefined);
  const tplActionRef = useRef<ActionType | undefined>(undefined);
  const logActionRef = useRef<ActionType | undefined>(undefined);

  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canCreate = hasPermission('infra:message:create');
  const canUpdate = hasPermission('infra:message:update');
  const canDelete = hasPermission('infra:message:delete');
  const canSend = hasPermission('infra:message:send');

  const [activeTab, setActiveTab] = useState<'channels' | 'templates' | 'logs'>('channels');
  const [simpleChannels, setSimpleChannels] = useState<SimpleChannel[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [sending, setSending] = useState(false);
  const [activeLog, setActiveLog] = useState<LogRow | null>(null);

  const [channelDialogOpen, setChannelDialogOpen] = useState(false);
  const [channelDialogKey, setChannelDialogKey] = useState(0);
  const [editingChannelId, setEditingChannelId] = useState(0);
  const [channelInitialValues, setChannelInitialValues] =
    useState<ChannelFormValues>(INITIAL_CHANNEL_FORM);

  const [tplDialogOpen, setTplDialogOpen] = useState(false);
  const [tplDialogKey, setTplDialogKey] = useState(0);
  const [editingTplId, setEditingTplId] = useState(0);
  const [tplInitialValues, setTplInitialValues] =
    useState<TemplateFormValues>(INITIAL_TEMPLATE_FORM);

  const [sendDialogOpen, setSendDialogOpen] = useState(false);
  const [sendDialogKey, setSendDialogKey] = useState(0);
  const [sendTemplateCode, setSendTemplateCode] = useState('');
  const [sendParamKeys, setSendParamKeys] = useState<string[]>([]);

  const loadSimpleChannels = useCallback(async (): Promise<SimpleChannel[]> => {
    try {
      const list = await unwrapApi(getAdminApiInfraMessageChannelSimpleList());
      setSimpleChannels(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  useEffect(() => {
    void loadSimpleChannels();
  }, [loadSimpleChannels]);

  const channelSelectOptions = useMemo(
    () =>
      simpleChannels.map((c) => ({
        label: `${c.name} (${c.code})`,
        value: c.code,
      })),
    [simpleChannels]
  );

  const openChannelCreate = useCallback(() => {
    setEditingChannelId(0);
    setChannelInitialValues(INITIAL_CHANNEL_FORM);
    setChannelDialogKey((k) => k + 1);
    setChannelDialogOpen(true);
  }, []);

  const openChannelEdit = useCallback((row: ChannelRow) => {
    setEditingChannelId(row.id);
    setChannelInitialValues({
      code: row.code,
      name: row.name,
      channelType: (row.channelType === 'email' || row.channelType === 'sms'
        ? row.channelType
        : 'webhook') as ChannelType,
      provider: (PROVIDER_OPTIONS.some((p) => p.value === row.provider)
        ? row.provider
        : 'mock') as ChannelProvider,
      configJson: '',
      status: row.status,
      remark: row.remark,
    });
    setChannelDialogKey((k) => k + 1);
    setChannelDialogOpen(true);
  }, []);

  const handleChannelSubmit = useCallback(
    async (values: ChannelFormValues) => {
      const trimmedConfig = (values.configJson ?? '').trim();
      setSubmitting(true);
      try {
        if (editingChannelId) {
          await unwrapApi(
            putAdminApiInfraMessageChannelUpdate({
              id: editingChannelId,
              name: values.name.trim(),
              channelType: values.channelType,
              provider: values.provider,
              ...(trimmedConfig ? { configJson: trimmedConfig } : {}),
              status: values.status,
              remark: values.remark ?? '',
            })
          );
          getFeedback().message.success('通道已更新');
        } else {
          await unwrapApi(
            postAdminApiInfraMessageChannelCreate({
              code: values.code.trim(),
              name: values.name.trim(),
              channelType: values.channelType,
              provider: values.provider,
              configJson: trimmedConfig,
              status: values.status,
              remark: values.remark ?? '',
            })
          );
          getFeedback().message.success('通道已创建');
        }
        setChannelDialogOpen(false);
        await channelActionRef.current?.reload();
        await loadSimpleChannels();
      } catch {
        // Request interceptor surfaces error notification.
      } finally {
        setSubmitting(false);
      }
    },
    [editingChannelId, loadSimpleChannels]
  );

  const handleChannelDelete = useCallback(
    async (id: number) => {
      try {
        await unwrapApi(deleteAdminApiInfraMessageChannelDelete({ id }));
        getFeedback().message.success('删除成功');
        await channelActionRef.current?.reload();
        await loadSimpleChannels();
      } catch {
        // Request interceptor surfaces error notification.
      }
    },
    [loadSimpleChannels]
  );

  const openTplCreate = useCallback(async () => {
    const list = await loadSimpleChannels();
    setEditingTplId(0);
    setTplInitialValues({
      ...INITIAL_TEMPLATE_FORM,
      channelCode: list[0]?.code ?? '',
    });
    setTplDialogKey((k) => k + 1);
    setTplDialogOpen(true);
  }, [loadSimpleChannels]);

  const openTplEdit = useCallback(
    async (row: TemplateRow) => {
      await loadSimpleChannels();
      setEditingTplId(row.id);
      setTplInitialValues({
        code: row.code,
        name: row.name,
        channelCode: row.channelCode,
        subject: row.subject,
        content: row.content,
        status: row.status,
        remark: row.remark,
      });
      setTplDialogKey((k) => k + 1);
      setTplDialogOpen(true);
    },
    [loadSimpleChannels]
  );

  const handleTplSubmit = useCallback(
    async (values: TemplateFormValues) => {
      setSubmitting(true);
      try {
        if (editingTplId) {
          await unwrapApi(
            putAdminApiInfraMessageTemplateUpdate({
              id: editingTplId,
              name: values.name.trim(),
              channelCode: values.channelCode,
              subject: values.subject ?? '',
              content: values.content,
              status: values.status,
              remark: values.remark ?? '',
            })
          );
          getFeedback().message.success('模板已更新');
        } else {
          await unwrapApi(
            postAdminApiInfraMessageTemplateCreate({
              code: values.code.trim(),
              name: values.name.trim(),
              channelCode: values.channelCode,
              subject: values.subject ?? '',
              content: values.content,
              status: values.status,
              remark: values.remark ?? '',
            })
          );
          getFeedback().message.success('模板已创建');
        }
        setTplDialogOpen(false);
        await tplActionRef.current?.reload();
      } catch {
        // Request interceptor surfaces error notification.
      } finally {
        setSubmitting(false);
      }
    },
    [editingTplId]
  );

  const handleTplDelete = useCallback(async (id: number) => {
    try {
      await unwrapApi(deleteAdminApiInfraMessageTemplateDelete({ id }));
      getFeedback().message.success('删除成功');
      await tplActionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const openSendDialog = useCallback((row: TemplateRow) => {
    setSendTemplateCode(row.code);
    setSendParamKeys([...(row.params ?? [])]);
    setSendDialogKey((k) => k + 1);
    setSendDialogOpen(true);
  }, []);

  const handleSendSubmit = useCallback(
    async (values: SendFormValues) => {
      setSending(true);
      try {
        const res = await unwrapApi(
          postAdminApiInfraMessageSend({
            templateCode: sendTemplateCode,
            recipient: values.recipient.trim(),
            params: values.params ?? {},
          })
        );
        if (res.status === 0) {
          getFeedback().message.success('消息已发送并写入日志');
        } else {
          getFeedback().message.warning(`发送失败: ${res.errorMsg}`);
        }
        setSendDialogOpen(false);
        setActiveTab('logs');
        await logActionRef.current?.reload();
      } catch {
        // Request interceptor surfaces error notification.
      } finally {
        setSending(false);
      }
    },
    [sendTemplateCode]
  );

  const handleTabChange = (key: string) => {
    const next = key as 'channels' | 'templates' | 'logs';
    setActiveTab(next);
    if (next === 'channels') {
      void channelActionRef.current?.reload();
    } else if (next === 'templates') {
      void tplActionRef.current?.reload();
    } else if (next === 'logs') {
      void logActionRef.current?.reload();
    }
  };

  const channelColumns = useMemo<ProColumns<ChannelRow>[]>(
    () => [
      { title: 'ID', dataIndex: 'id', width: 70, hideInSearch: true },
      {
        title: '通道编码',
        dataIndex: 'code',
        width: 160,
        fieldProps: { placeholder: '通道编码', allowClear: true },
      },
      {
        title: '通道名称',
        dataIndex: 'name',
        width: 160,
        fieldProps: { placeholder: '通道名称', allowClear: true },
      },
      {
        title: '通道类型',
        dataIndex: 'channelType',
        width: 110,
        valueType: 'select',
        fieldProps: {
          placeholder: '类型',
          allowClear: true,
          options: CHANNEL_TYPE_OPTIONS,
        },
      },
      { title: '服务商', dataIndex: 'provider', width: 130, hideInSearch: true },
      {
        title: '加密配置',
        dataIndex: 'hasConfig',
        width: 110,
        hideInSearch: true,
        render: (_, row) => (
          <Tag color={row.hasConfig ? 'success' : 'default'}>
            {row.hasConfig ? '已配置' : '无配置'}
          </Tag>
        ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 90,
        hideInSearch: true,
        render: (_, row) => <DictTag type="sys_common_status" value={row.status} />,
      },
      { title: '备注', dataIndex: 'remark', ellipsis: true, hideInSearch: true },
      {
        title: '操作',
        valueType: 'option',
        width: 140,
        fixed: 'right',
        render: (_, row) => {
          const actions: ReactNode[] = [];
          if (canUpdate) {
            actions.push(
              <Button key="edit" type="link" size="small" onClick={() => openChannelEdit(row)}>
                编辑
              </Button>
            );
          }
          if (canDelete) {
            actions.push(
              <Popconfirm
                key="delete"
                title="确认删除该消息通道？"
                onConfirm={() => void handleChannelDelete(row.id)}
              >
                <Button type="link" size="small" danger>
                  删除
                </Button>
              </Popconfirm>
            );
          }
          return actions;
        },
      },
    ],
    [canDelete, canUpdate, handleChannelDelete, openChannelEdit]
  );

  const tplColumns = useMemo<ProColumns<TemplateRow>[]>(
    () => [
      { title: 'ID', dataIndex: 'id', width: 70, hideInSearch: true },
      {
        title: '模板编码',
        dataIndex: 'code',
        width: 160,
        fieldProps: { placeholder: '模板编码', allowClear: true },
      },
      {
        title: '模板名称',
        dataIndex: 'name',
        width: 160,
        fieldProps: { placeholder: '模板名称', allowClear: true },
      },
      {
        title: '绑定通道',
        dataIndex: 'channelCode',
        width: 150,
        valueType: 'select',
        fieldProps: {
          placeholder: '绑定通道',
          allowClear: true,
          options: channelSelectOptions,
        },
      },
      { title: '主题', dataIndex: 'subject', width: 180, ellipsis: true, hideInSearch: true },
      {
        title: '模板变量',
        dataIndex: 'params',
        width: 180,
        hideInSearch: true,
        render: (_, row) =>
          (row.params ?? []).map((p) => (
            <Tag key={p} className="mr-1 mb-1">
              {p}
            </Tag>
          )),
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 90,
        hideInSearch: true,
        render: (_, row) => <DictTag type="sys_common_status" value={row.status} />,
      },
      {
        title: '操作',
        valueType: 'option',
        width: 220,
        fixed: 'right',
        render: (_, row) => {
          const actions: ReactNode[] = [];
          if (canSend) {
            actions.push(
              <Button
                key="send"
                type="link"
                size="small"
                className="!text-emerald-600 hover:!text-emerald-500"
                onClick={() => openSendDialog(row)}
              >
                测试发送
              </Button>
            );
          }
          if (canUpdate) {
            actions.push(
              <Button key="edit" type="link" size="small" onClick={() => void openTplEdit(row)}>
                编辑
              </Button>
            );
          }
          if (canDelete) {
            actions.push(
              <Popconfirm
                key="delete"
                title="确认删除该消息模板？"
                onConfirm={() => void handleTplDelete(row.id)}
              >
                <Button type="link" size="small" danger>
                  删除
                </Button>
              </Popconfirm>
            );
          }
          return actions;
        },
      },
    ],
    [canDelete, canSend, canUpdate, channelSelectOptions, handleTplDelete, openSendDialog, openTplEdit]
  );

  const logColumns = useMemo<ProColumns<LogRow>[]>(
    () => [
      { title: 'ID', dataIndex: 'id', width: 75, hideInSearch: true },
      {
        title: '通道',
        dataIndex: 'channelCode',
        width: 140,
        valueType: 'select',
        fieldProps: {
          placeholder: '消息通道',
          allowClear: true,
          options: channelSelectOptions,
        },
      },
      {
        title: '模板',
        dataIndex: 'templateCode',
        width: 140,
        fieldProps: { placeholder: '模板编码', allowClear: true },
      },
      {
        title: '接收人',
        dataIndex: 'recipient',
        width: 180,
        ellipsis: true,
        fieldProps: { placeholder: '接收人', allowClear: true },
      },
      { title: '主题', dataIndex: 'subject', width: 160, ellipsis: true, hideInSearch: true },
      { title: '发送内容', dataIndex: 'content', width: 200, ellipsis: true, hideInSearch: true },
      {
        title: '状态',
        dataIndex: 'status',
        width: 85,
        valueType: 'select',
        fieldProps: {
          placeholder: '发送结果',
          allowClear: true,
          options: [
            { label: '成功', value: 0 },
            { label: '失败', value: 1 },
          ],
        },
        render: (_, row) => (
          <Tag color={row.status === 0 ? 'success' : 'error'}>
            {row.status === 0 ? '成功' : '失败'}
          </Tag>
        ),
      },
      {
        title: '发送时间',
        dataIndex: 'sendTime',
        width: 170,
        hideInSearch: true,
        render: (_, row) => formatDateTime(row.sendTime),
      },
      {
        title: '详情',
        valueType: 'option',
        width: 75,
        fixed: 'right',
        render: (_, row) => [
          <Button key="view" type="link" size="small" onClick={() => setActiveLog(row)}>
            查看
          </Button>,
        ],
      },
    ],
    [channelSelectOptions]
  );

  const tabItems = [
    {
      key: 'channels',
      label: '消息通道',
      children: (
        <ProTable<ChannelRow, ChannelSearchParams>
          rowKey="id"
          actionRef={channelActionRef}
          columns={channelColumns}
          scroll={{ x: 1000 }}
          cardProps={false}
          search={{
            labelWidth: 'auto',
            defaultCollapsed: false,
            searchText: '查询',
            resetText: '重置',
          }}
          options={{ setting: true, reload: true, density: true, fullScreen: false }}
          pagination={{ defaultPageSize: 10, showSizeChanger: true }}
          request={async (params) => {
            try {
              const res = await unwrapApi(
                getAdminApiInfraMessageChannelPage({
                  pageNo: params.current ?? 1,
                  pageSize: params.pageSize ?? 10,
                  code: params.code || undefined,
                  name: params.name || undefined,
                  channelType: params.channelType || undefined,
                })
              );
              return { data: res.list, total: res.total, success: true };
            } catch {
              return { data: [], total: 0, success: false };
            }
          }}
          toolBarRender={() =>
            canCreate
              ? [
                  <Button
                    key="create"
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={openChannelCreate}
                  >
                    新增通道
                  </Button>,
                ]
              : []
          }
        />
      ),
    },
    {
      key: 'templates',
      label: '消息模板',
      children: (
        <ProTable<TemplateRow, TemplateSearchParams>
          rowKey="id"
          actionRef={tplActionRef}
          columns={tplColumns}
          scroll={{ x: 1080 }}
          cardProps={false}
          search={{
            labelWidth: 'auto',
            defaultCollapsed: false,
            searchText: '查询',
            resetText: '重置',
          }}
          options={{ setting: true, reload: true, density: true, fullScreen: false }}
          pagination={{ defaultPageSize: 10, showSizeChanger: true }}
          request={async (params) => {
            try {
              const res = await unwrapApi(
                getAdminApiInfraMessageTemplatePage({
                  pageNo: params.current ?? 1,
                  pageSize: params.pageSize ?? 10,
                  code: params.code || undefined,
                  name: params.name || undefined,
                  channelCode: params.channelCode || undefined,
                })
              );
              return { data: res.list, total: res.total, success: true };
            } catch {
              return { data: [], total: 0, success: false };
            }
          }}
          toolBarRender={() =>
            canCreate
              ? [
                  <Button
                    key="create"
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => void openTplCreate()}
                  >
                    新增模板
                  </Button>,
                ]
              : []
          }
        />
      ),
    },
    {
      key: 'logs',
      label: '发送日志',
      children: (
        <ProTable<LogRow, LogSearchParams>
          rowKey="id"
          actionRef={logActionRef}
          columns={logColumns}
          scroll={{ x: 1120 }}
          cardProps={false}
          search={{
            labelWidth: 'auto',
            defaultCollapsed: false,
            searchText: '查询',
            resetText: '重置',
          }}
          options={{ setting: true, reload: true, density: true, fullScreen: false }}
          pagination={{ defaultPageSize: 10, showSizeChanger: true }}
          request={async (params) => {
            try {
              const res = await unwrapApi(
                getAdminApiInfraMessageLogPage({
                  pageNo: params.current ?? 1,
                  pageSize: params.pageSize ?? 10,
                  channelCode: params.channelCode || undefined,
                  templateCode: params.templateCode || undefined,
                  recipient: params.recipient || undefined,
                  status: params.status,
                })
              );
              return { data: res.list, total: res.total, success: true };
            } catch {
              return { data: [], total: 0, success: false };
            }
          }}
        />
      ),
    },
  ];

  return (
    <Card variant="borderless" className="shadow-sm">
      <Tabs activeKey={activeTab} onChange={handleTabChange} items={tabItems} />

      <Modal
        open={channelDialogOpen}
        title={editingChannelId ? '编辑消息通道' : '新增消息通道'}
        width={560}
        footer={null}
        destroyOnHidden
        onCancel={() => setChannelDialogOpen(false)}
        afterClose={() => setEditingChannelId(0)}
      >
        <ChannelFormContent
          key={channelDialogKey}
          isEdit={Boolean(editingChannelId)}
          initialValues={channelInitialValues}
          submitting={submitting}
          onCancel={() => setChannelDialogOpen(false)}
          onSubmit={handleChannelSubmit}
        />
      </Modal>

      <Modal
        open={tplDialogOpen}
        title={editingTplId ? '编辑消息模板' : '新增消息模板'}
        width={560}
        footer={null}
        destroyOnHidden
        onCancel={() => setTplDialogOpen(false)}
        afterClose={() => setEditingTplId(0)}
      >
        <TemplateFormContent
          key={tplDialogKey}
          isEdit={Boolean(editingTplId)}
          initialValues={tplInitialValues}
          simpleChannels={simpleChannels}
          submitting={submitting}
          onCancel={() => setTplDialogOpen(false)}
          onSubmit={handleTplSubmit}
        />
      </Modal>

      <Modal
        open={sendDialogOpen}
        title="测试发送消息"
        width={480}
        footer={null}
        destroyOnHidden
        onCancel={() => setSendDialogOpen(false)}
      >
        <SendFormContent
          key={sendDialogKey}
          templateCode={sendTemplateCode}
          paramKeys={sendParamKeys}
          sending={sending}
          onCancel={() => setSendDialogOpen(false)}
          onSubmit={handleSendSubmit}
        />
      </Modal>

      <Drawer
        open={Boolean(activeLog)}
        title="发送日志详情"
        size={520}
        onClose={() => setActiveLog(null)}
      >
        {activeLog ? (
          <div className="space-y-3 text-sm">
            <div>
              <span className="text-slate-400">消息通道：</span>
              {activeLog.channelCode} ({activeLog.channelType})
            </div>
            <div>
              <span className="text-slate-400">消息模板：</span>
              {activeLog.templateCode}
            </div>
            <div>
              <span className="text-slate-400">接收人：</span>
              {activeLog.recipient}
            </div>
            <div>
              <span className="text-slate-400">发送结果：</span>
              <Tag color={activeLog.status === 0 ? 'success' : 'error'}>
                {activeLog.status === 0 ? '成功' : '失败'}
              </Tag>
            </div>
            <div>
              <span className="text-slate-400">发送时间：</span>
              {formatDateTime(activeLog.sendTime)}
            </div>
            {activeLog.errorMsg ? (
              <div>
                <div className="text-slate-400 mb-1">错误信息：</div>
                <div className="rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 p-3 text-xs break-all">
                  {activeLog.errorMsg}
                </div>
              </div>
            ) : null}
            <div>
              <div className="text-slate-400 mb-1">消息主题：</div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
                {activeLog.subject || '-'}
              </div>
            </div>
            <div>
              <div className="text-slate-400 mb-1">渲染内容：</div>
              <pre className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-lg text-xs whitespace-pre-wrap break-all m-0">
                {activeLog.content}
              </pre>
            </div>
            <div>
              <div className="text-slate-400 mb-1">模板参数：</div>
              <pre className="bg-slate-950 text-slate-100 p-3 rounded-lg text-xs overflow-auto max-h-60 m-0">
                {JSON.stringify(activeLog.params ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        ) : null}
      </Drawer>
    </Card>
  );
}
