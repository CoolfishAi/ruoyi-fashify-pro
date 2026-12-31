import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { ProTable, type ActionType, type ProColumns } from '@ant-design/pro-components';
import { Button, Form, Input, Modal, Popconfirm, Radio } from 'antd';
import {
  deleteAdminApiSystemNoticeDelete,
  getAdminApiSystemNoticePage,
  postAdminApiSystemNoticeCreate,
  postAdminApiSystemNoticePush,
  putAdminApiSystemNoticeUpdate,
  unwrapApi,
} from '@/api';
import type { GetAdminApiSystemNoticePage200DataListItem } from '@/api/generated/model/getAdminApiSystemNoticePage200DataListItem';
import { DictSelect } from '@/components/DictSelect';
import { DictTag } from '@/components/DictTag';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';
import { formatDateTime } from '@/utils/format';

type NoticeRow = GetAdminApiSystemNoticePage200DataListItem;

type NoticeSearchParams = {
  title?: string;
  type?: number;
};

interface NoticeFormValues {
  title: string;
  type: number;
  content: string;
  status: number;
}

const INITIAL_NOTICE_FORM: NoticeFormValues = {
  title: '',
  type: 1,
  content: '',
  status: 0,
};

interface NoticeFormContentProps {
  initialValues: NoticeFormValues;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: NoticeFormValues) => Promise<void>;
}

function NoticeFormContent({
  initialValues,
  submitting,
  onCancel,
  onSubmit,
}: NoticeFormContentProps) {
  const [form] = Form.useForm<NoticeFormValues>();

  return (
    <Form<NoticeFormValues>
      form={form}
      labelCol={{ span: 5 }}
      wrapperCol={{ span: 19 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item
        label="标题"
        name="title"
        rules={[{ required: true, message: '请输入公告标题' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item label="类型" name="type">
        <DictSelect type="sys_notice_type" allowClear={false} />
      </Form.Item>
      <Form.Item
        label="内容"
        name="content"
        rules={[{ required: true, message: '请输入公告内容' }]}
      >
        <Input.TextArea rows={5} />
      </Form.Item>
      <Form.Item label="状态" name="status">
        <Radio.Group
          options={[
            { label: '正常', value: 0 },
            { label: '停用', value: 1 },
          ]}
        />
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

export default function SystemNoticePage() {
  const actionRef = useRef<ActionType | undefined>(undefined);

  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canCreate = hasPermission('system:notice:create');
  const canUpdate = hasPermission('system:notice:update');
  const canDelete = hasPermission('system:notice:delete');

  const [submitting, setSubmitting] = useState(false);
  const [pushingId, setPushingId] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [dialogTitle, setDialogTitle] = useState('新增公告');
  const [editingId, setEditingId] = useState(0);
  const [modalInitialValues, setModalInitialValues] =
    useState<NoticeFormValues>(INITIAL_NOTICE_FORM);

  const openCreate = () => {
    setEditingId(0);
    setDialogTitle('新增公告');
    setModalInitialValues(INITIAL_NOTICE_FORM);
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  };

  const openEdit = useCallback((row: NoticeRow) => {
    setEditingId(row.id);
    setDialogTitle('编辑公告');
    setModalInitialValues({
      title: row.title ?? '',
      type: row.type ?? 1,
      content: row.content ?? '',
      status: row.status ?? 0,
    });
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }, []);

  const closeDialog = () => {
    setDialogOpen(false);
  };

  const handleSubmit = async (values: NoticeFormValues) => {
    const payload = {
      title: values.title,
      type: values.type ?? 1,
      content: values.content,
      status: values.status ?? 0,
    };
    setSubmitting(true);
    try {
      if (editingId) {
        await unwrapApi(putAdminApiSystemNoticeUpdate({ id: editingId, ...payload }));
        getFeedback().message.success('公告已更新');
      } else {
        await unwrapApi(postAdminApiSystemNoticeCreate(payload));
        getFeedback().message.success('公告已创建');
      }
      closeDialog();
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSubmitting(false);
    }
  };

  const handlePush = useCallback(async (id: number) => {
    setPushingId(id);
    try {
      const res = await unwrapApi(postAdminApiSystemNoticePush({ id }));
      getFeedback().message.success(`已向 ${res.pushedCount} 位租户成员推送站内通知`);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setPushingId((current) => (current === id ? null : current));
    }
  }, []);

  const handleDelete = useCallback(async (id: number) => {
    try {
      await unwrapApi(deleteAdminApiSystemNoticeDelete({ id }));
      getFeedback().message.success('删除成功');
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const columns = useMemo<ProColumns<NoticeRow>[]>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 75,
        hideInSearch: true,
      },
      {
        title: '标题',
        dataIndex: 'title',
        width: 240,
        order: 2,
        fieldProps: {
          placeholder: '公告标题',
          allowClear: true,
        },
      },
      {
        title: '类型',
        dataIndex: 'type',
        width: 100,
        order: 1,
        renderFormItem: () => <DictSelect type="sys_notice_type" placeholder="类型" />,
        render: (_, row) => <DictTag type="sys_notice_type" value={row.type} />,
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 90,
        hideInSearch: true,
        render: (_, row) => <DictTag type="sys_common_status" value={row.status} />,
      },
      {
        title: '发布人',
        dataIndex: 'creator',
        width: 110,
        hideInSearch: true,
      },
      {
        title: '创建时间',
        dataIndex: 'createTime',
        width: 170,
        hideInSearch: true,
        render: (_, row) => formatDateTime(row.createTime),
      },
      {
        title: '操作',
        valueType: 'option',
        width: 220,
        fixed: 'right',
        render: (_, row) => {
          const actions: ReactNode[] = [];
          if (canUpdate) {
            actions.push(
              <Button
                key="push"
                type="link"
                size="small"
                loading={pushingId === row.id}
                className="!text-emerald-600 hover:!text-emerald-500"
                onClick={() => void handlePush(row.id)}
              >
                推送站内信
              </Button>,
              <Button key="edit" type="link" size="small" onClick={() => openEdit(row)}>
                编辑
              </Button>
            );
          }
          if (canDelete) {
            actions.push(
              <Popconfirm
                key="delete"
                title="确认删除？"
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
    [canDelete, canUpdate, handleDelete, handlePush, openEdit, pushingId]
  );

  return (
    <>
      <ProTable<NoticeRow, NoticeSearchParams>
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
              getAdminApiSystemNoticePage({
                pageNo: params.current ?? 1,
                pageSize: params.pageSize ?? 10,
                title: params.title || undefined,
                type: params.type,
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
                  新增公告
                </Button>,
              ]
            : []
        }
      />

      <Modal
        open={dialogOpen}
        title={dialogTitle}
        width={540}
        footer={null}
        destroyOnHidden
        onCancel={closeDialog}
      >
        <NoticeFormContent
          key={dialogKey}
          initialValues={modalInitialValues}
          submitting={submitting}
          onCancel={closeDialog}
          onSubmit={handleSubmit}
        />
      </Modal>
    </>
  );
}
