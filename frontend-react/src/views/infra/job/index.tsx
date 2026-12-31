import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { ProTable, type ActionType, type ProColumns } from '@ant-design/pro-components';
import {
  Button,
  Drawer,
  Form,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Select,
  Switch,
  Table,
  Tag,
  type TableColumnsType,
} from 'antd';
import {
  deleteAdminApiInfraJobDelete,
  getAdminApiInfraJobHandlers,
  getAdminApiInfraJobLogPage,
  getAdminApiInfraJobPage,
  postAdminApiInfraJobCreate,
  postAdminApiInfraJobTrigger,
  putAdminApiInfraJobUpdate,
  putAdminApiInfraJobUpdateStatus,
  unwrapApi,
} from '@/api';
import type { GetAdminApiInfraJobHandlers200DataItem } from '@/api/generated/model/getAdminApiInfraJobHandlers200DataItem';
import type { GetAdminApiInfraJobLogPage200DataListItem } from '@/api/generated/model/getAdminApiInfraJobLogPage200DataListItem';
import type { GetAdminApiInfraJobPage200DataListItem } from '@/api/generated/model/getAdminApiInfraJobPage200DataListItem';
import { DictSelect } from '@/components/DictSelect';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';
import { formatDateTime } from '@/utils/format';

type JobRow = GetAdminApiInfraJobPage200DataListItem;
type JobLogRow = GetAdminApiInfraJobLogPage200DataListItem;
type JobHandler = GetAdminApiInfraJobHandlers200DataItem;

type JobSearchParams = {
  name?: string;
  status?: number;
};

interface JobFormValues {
  name: string;
  handlerName: string;
  handlerParam: string;
  cronExpression: string;
  status: number;
  remark: string;
}

const INITIAL_JOB_FORM: JobFormValues = {
  name: '',
  handlerName: 'demoHeartbeat',
  handlerParam: '',
  cronExpression: '0 */30 * * * *',
  status: 1,
  remark: '',
};

interface JobFormContentProps {
  initialValues: JobFormValues;
  handlers: JobHandler[];
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: JobFormValues) => Promise<void>;
}

function JobFormContent({
  initialValues,
  handlers,
  submitting,
  onCancel,
  onSubmit,
}: JobFormContentProps) {
  const [form] = Form.useForm<JobFormValues>();

  const handlerOptions = useMemo(
    () =>
      handlers.map((h) => ({
        label: `${h.label} (${h.name})`,
        value: h.name,
      })),
    [handlers]
  );

  return (
    <Form<JobFormValues>
      form={form}
      labelCol={{ span: 6 }}
      wrapperCol={{ span: 18 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item
        label="任务名称"
        name="name"
        rules={[{ required: true, message: '请输入任务名称' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="处理器"
        name="handlerName"
        rules={[{ required: true, message: '请选择处理器' }]}
      >
        <Select options={handlerOptions} className="w-full" />
      </Form.Item>
      <Form.Item
        label="Cron 表达式"
        name="cronExpression"
        rules={[{ required: true, message: '请输入 Cron 表达式' }]}
      >
        <Input placeholder="如 0 */10 * * * *" />
      </Form.Item>
      <Form.Item label="参数 JSON" name="handlerParam">
        <Input placeholder='如 {"retentionDays":30}' />
      </Form.Item>
      <Form.Item label="状态" name="status">
        <Radio.Group
          options={[
            { label: '运行中', value: 0 },
            { label: '已暂停', value: 1 },
          ]}
        />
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

export default function InfraJobPage() {
  const actionRef = useRef<ActionType | undefined>(undefined);
  const logSeqRef = useRef(0);

  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canCreate = hasPermission('infra:job:create');
  const canUpdate = hasPermission('infra:job:update');
  const canDelete = hasPermission('infra:job:delete');
  const canTrigger = hasPermission('infra:job:trigger');

  const [handlers, setHandlers] = useState<JobHandler[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [triggeringId, setTriggeringId] = useState<number | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [dialogTitle, setDialogTitle] = useState('新增定时任务');
  const [editingId, setEditingId] = useState(0);
  const [modalInitialValues, setModalInitialValues] = useState<JobFormValues>(INITIAL_JOB_FORM);

  const [logDrawerOpen, setLogDrawerOpen] = useState(false);
  const [logLoading, setLogLoading] = useState(false);
  const [activeJob, setActiveJob] = useState<JobRow | null>(null);
  const [logList, setLogList] = useState<JobLogRow[]>([]);

  useEffect(() => {
    void unwrapApi(getAdminApiInfraJobHandlers())
      .then((res) => setHandlers(res))
      .catch(() => setHandlers([]));
  }, []);

  const openCreate = () => {
    setEditingId(0);
    setDialogTitle('新增定时任务');
    setModalInitialValues(INITIAL_JOB_FORM);
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  };

  const openEdit = useCallback((row: JobRow) => {
    setEditingId(row.id);
    setDialogTitle('编辑定时任务');
    setModalInitialValues({
      name: row.name ?? '',
      handlerName: row.handlerName ?? 'demoHeartbeat',
      handlerParam: row.handlerParam ?? '',
      cronExpression: row.cronExpression ?? '0 */30 * * * *',
      status: row.status ?? 1,
      remark: row.remark ?? '',
    });
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }, []);

  const closeDialog = () => {
    setDialogOpen(false);
  };

  const handleSubmit = async (values: JobFormValues) => {
    const payload = {
      name: values.name,
      handlerName: values.handlerName,
      handlerParam: values.handlerParam ?? '',
      cronExpression: values.cronExpression,
      status: values.status ?? 1,
      remark: values.remark ?? '',
    };
    setSubmitting(true);
    try {
      if (editingId) {
        await unwrapApi(putAdminApiInfraJobUpdate({ id: editingId, ...payload }));
        getFeedback().message.success('任务已更新');
      } else {
        await unwrapApi(postAdminApiInfraJobCreate(payload));
        getFeedback().message.success('任务已创建');
      }
      closeDialog();
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = useCallback(async (row: JobRow, enabled: boolean) => {
    const nextStatus = enabled ? 0 : 1;
    setTogglingId(row.id);
    try {
      await unwrapApi(putAdminApiInfraJobUpdateStatus({ id: row.id, status: nextStatus }));
      getFeedback().message.success(enabled ? '任务已启动' : '任务已暂停');
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setTogglingId((current) => (current === row.id ? null : current));
    }
  }, []);

  const handleTrigger = useCallback(async (row: JobRow) => {
    setTriggeringId(row.id);
    try {
      const res = await unwrapApi(postAdminApiInfraJobTrigger({ id: row.id }));
      if (res.status !== 0) {
        getFeedback().message.error(`执行失败 (${res.duration}ms): ${res.result}`);
      } else {
        getFeedback().message.success(`执行完成 (${res.duration}ms): ${res.result}`);
      }
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setTriggeringId((current) => (current === row.id ? null : current));
    }
  }, []);

  const handleDelete = useCallback(async (id: number) => {
    try {
      await unwrapApi(deleteAdminApiInfraJobDelete({ id }));
      getFeedback().message.success('删除成功');
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const openLogs = useCallback(async (row: JobRow) => {
    const seq = ++logSeqRef.current;
    setActiveJob(row);
    setLogList([]);
    setLogDrawerOpen(true);
    setLogLoading(true);
    try {
      const res = await unwrapApi(
        getAdminApiInfraJobLogPage({ jobId: row.id, pageNo: 1, pageSize: 30 })
      );
      if (seq !== logSeqRef.current) return;
      setLogList(res.list);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      if (seq === logSeqRef.current) {
        setLogLoading(false);
      }
    }
  }, []);

  const columns = useMemo<ProColumns<JobRow>[]>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 70,
        hideInSearch: true,
      },
      {
        title: '任务名称',
        dataIndex: 'name',
        width: 160,
        order: 2,
        fieldProps: {
          placeholder: '任务名称',
          allowClear: true,
        },
      },
      {
        title: '处理器',
        dataIndex: 'handlerName',
        width: 150,
        hideInSearch: true,
      },
      {
        title: 'Cron 表达式',
        dataIndex: 'cronExpression',
        width: 160,
        hideInSearch: true,
      },
      {
        title: '运行状态',
        dataIndex: 'status',
        width: 110,
        order: 1,
        renderFormItem: () => <DictSelect type="infra_job_status" placeholder="状态" />,
        render: (_, row) => (
          <Switch
            checked={row.status === 0}
            checkedChildren="启"
            unCheckedChildren="停"
            loading={togglingId === row.id}
            disabled={!canUpdate}
            onChange={(checked) => void handleToggleStatus(row, checked)}
          />
        ),
      },
      {
        title: '说明',
        dataIndex: 'remark',
        ellipsis: true,
        hideInSearch: true,
      },
      {
        title: '操作',
        valueType: 'option',
        width: 240,
        fixed: 'right',
        render: (_, row) => {
          const actions: ReactNode[] = [];
          if (canTrigger) {
            actions.push(
              <Button
                key="trigger"
                type="link"
                size="small"
                loading={triggeringId === row.id}
                className="!text-emerald-600 hover:!text-emerald-500"
                onClick={() => void handleTrigger(row)}
              >
                执行一次
              </Button>
            );
          }
          actions.push(
            <Button key="logs" type="link" size="small" onClick={() => void openLogs(row)}>
              执行日志
            </Button>
          );
          if (canUpdate) {
            actions.push(
              <Button key="edit" type="link" size="small" onClick={() => openEdit(row)}>
                编辑
              </Button>
            );
          }
          if (canDelete) {
            actions.push(
              <Popconfirm
                key="delete"
                title="确认删除该任务？"
                onConfirm={() => void handleDelete(row.id)}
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
    [
      canDelete,
      canTrigger,
      canUpdate,
      handleDelete,
      handleToggleStatus,
      handleTrigger,
      openEdit,
      openLogs,
      togglingId,
      triggeringId,
    ]
  );

  const logColumns = useMemo<TableColumnsType<JobLogRow>>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 65,
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 80,
        render: (val: number) => (
          <Tag color={val === 0 ? 'success' : 'error'}>{val === 0 ? '成功' : '失败'}</Tag>
        ),
      },
      {
        title: '耗时',
        dataIndex: 'duration',
        width: 80,
        render: (val: number) => `${val}ms`,
      },
      {
        title: '执行输出',
        dataIndex: 'result',
        ellipsis: true,
      },
      {
        title: '开始时间',
        dataIndex: 'beginTime',
        width: 165,
        render: (val: string) => formatDateTime(val),
      },
    ],
    []
  );

  return (
    <>
      <ProTable<JobRow, JobSearchParams>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        scroll={{ x: 960 }}
        cardProps={{ variant: 'borderless', className: 'shadow-sm' }}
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
              getAdminApiInfraJobPage({
                pageNo: params.current ?? 1,
                pageSize: params.pageSize ?? 10,
                name: params.name || undefined,
                status: params.status,
              })
            );
            return {
              data: res.list,
              total: res.total,
              success: true,
            };
          } catch {
            return {
              data: [],
              total: 0,
              success: false,
            };
          }
        }}
        toolBarRender={() =>
          canCreate
            ? [
                <Button key="create" type="primary" icon={<PlusOutlined />} onClick={openCreate}>
                  新增任务
                </Button>,
              ]
            : []
        }
      />

      <Modal
        open={dialogOpen}
        title={dialogTitle}
        width={500}
        footer={null}
        destroyOnHidden
        onCancel={closeDialog}
        afterClose={() => setEditingId(0)}
      >
        <JobFormContent
          key={dialogKey}
          initialValues={modalInitialValues}
          handlers={handlers}
          submitting={submitting}
          onCancel={closeDialog}
          onSubmit={handleSubmit}
        />
      </Modal>

      <Drawer
        open={logDrawerOpen}
        title={activeJob ? `执行日志 · ${activeJob.name}` : '执行日志'}
        size={680}
        destroyOnHidden
        onClose={() => setLogDrawerOpen(false)}
      >
        <Table<JobLogRow>
          rowKey="id"
          size="small"
          bordered
          loading={logLoading}
          dataSource={logList}
          columns={logColumns}
          pagination={false}
        />
      </Drawer>
    </>
  );
}
