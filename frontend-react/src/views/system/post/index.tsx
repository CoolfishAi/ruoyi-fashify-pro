import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { ProTable, type ActionType, type ProColumns } from '@ant-design/pro-components';
import { Button, Form, Input, InputNumber, Modal, Popconfirm, Radio } from 'antd';
import {
  deleteAdminApiSystemPostDelete,
  getAdminApiSystemPostPage,
  postAdminApiSystemPostCreate,
  putAdminApiSystemPostUpdate,
  unwrapApi,
} from '@/api';
import { DictSelect } from '@/components/DictSelect';
import { DictTag } from '@/components/DictTag';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';

interface PostRow {
  id: number;
  code: string;
  name: string;
  sort: number;
  status: number;
  remark: string;
}

type PostSearchParams = {
  name?: string;
  code?: string;
  status?: number;
};

interface PostFormValues {
  code: string;
  name: string;
  sort: number;
  status: number;
  remark: string;
}

const INITIAL_POST_FORM: PostFormValues = {
  code: '',
  name: '',
  sort: 0,
  status: 0,
  remark: '',
};

interface PostFormContentProps {
  initialValues: PostFormValues;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: PostFormValues) => Promise<void>;
}

function PostFormContent({
  initialValues,
  submitting,
  onCancel,
  onSubmit,
}: PostFormContentProps) {
  const [form] = Form.useForm<PostFormValues>();

  return (
    <Form<PostFormValues>
      form={form}
      labelCol={{ span: 5 }}
      wrapperCol={{ span: 19 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item
        label="岗位编码"
        name="code"
        rules={[{ required: true, message: '请输入岗位编码' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="岗位名称"
        name="name"
        rules={[{ required: true, message: '请输入岗位名称' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item label="排序" name="sort">
        <InputNumber min={0} style={{ width: '100%' }} />
      </Form.Item>
      <Form.Item label="状态" name="status">
        <Radio.Group
          options={[
            { label: '正常', value: 0 },
            { label: '停用', value: 1 },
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

export default function SystemPostPage() {
  const actionRef = useRef<ActionType | undefined>(undefined);

  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canCreate = hasPermission('system:post:create');
  const canUpdate = hasPermission('system:post:update');
  const canDelete = hasPermission('system:post:delete');

  const [submitting, setSubmitting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [dialogTitle, setDialogTitle] = useState('新增岗位');
  const [editingId, setEditingId] = useState(0);
  const [modalInitialValues, setModalInitialValues] = useState<PostFormValues>(INITIAL_POST_FORM);

  const openCreate = () => {
    setEditingId(0);
    setDialogTitle('新增岗位');
    setModalInitialValues(INITIAL_POST_FORM);
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  };

  const openEdit = useCallback((row: PostRow) => {
    setEditingId(row.id);
    setDialogTitle('编辑岗位');
    setModalInitialValues({
      code: row.code ?? '',
      name: row.name ?? '',
      sort: row.sort ?? 0,
      status: row.status ?? 0,
      remark: row.remark ?? '',
    });
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }, []);

  const closeDialog = () => {
    setDialogOpen(false);
  };

  const handleSubmit = async (values: PostFormValues) => {
    const payload: PostFormValues = {
      code: values.code,
      name: values.name,
      sort: values.sort ?? 0,
      status: values.status ?? 0,
      remark: values.remark ?? '',
    };
    setSubmitting(true);
    try {
      if (editingId) {
        await unwrapApi(putAdminApiSystemPostUpdate({ id: editingId, ...payload }));
        getFeedback().message.success('岗位已更新');
      } else {
        await unwrapApi(postAdminApiSystemPostCreate(payload));
        getFeedback().message.success('岗位已创建');
      }
      closeDialog();
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = useCallback(async (id: number) => {
    try {
      await unwrapApi(deleteAdminApiSystemPostDelete({ id }));
      getFeedback().message.success('删除成功');
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const columns = useMemo<ProColumns<PostRow>[]>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 75,
        hideInSearch: true,
      },
      {
        title: '岗位编码',
        dataIndex: 'code',
        width: 160,
        order: 2,
        fieldProps: {
          placeholder: '岗位编码',
          allowClear: true,
        },
      },
      {
        title: '岗位名称',
        dataIndex: 'name',
        width: 160,
        order: 3,
        fieldProps: {
          placeholder: '岗位名称',
          allowClear: true,
        },
      },
      {
        title: '排序',
        dataIndex: 'sort',
        width: 80,
        hideInSearch: true,
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 90,
        order: 1,
        renderFormItem: () => <DictSelect type="sys_common_status" placeholder="状态" />,
        render: (_, row) => <DictTag type="sys_common_status" value={row.status} />,
      },
      {
        title: '备注',
        dataIndex: 'remark',
        ellipsis: true,
        hideInSearch: true,
      },
      {
        title: '操作',
        valueType: 'option',
        width: 140,
        fixed: 'right',
        render: (_, row) => {
          const actions: ReactNode[] = [];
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
                title="确认删除该岗位？"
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
    [canDelete, canUpdate, handleDelete, openEdit]
  );

  return (
    <>
      <ProTable<PostRow, PostSearchParams>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        scroll={{ x: 900 }}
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
              getAdminApiSystemPostPage({
                pageNo: params.current ?? 1,
                pageSize: params.pageSize ?? 10,
                name: params.name || undefined,
                code: params.code || undefined,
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
                  新增岗位
                </Button>,
              ]
            : []
        }
      />

      <Modal
        open={dialogOpen}
        title={dialogTitle}
        width={460}
        footer={null}
        destroyOnHidden
        onCancel={closeDialog}
        afterClose={() => setEditingId(0)}
      >
        <PostFormContent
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
