import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { ProTable, type ActionType, type ProColumns } from '@ant-design/pro-components';
import { Button, Form, Input, Modal, Popconfirm, Switch, Tag } from 'antd';
import {
  deleteAdminApiInfraConfigDelete,
  getAdminApiInfraConfigPage,
  postAdminApiInfraConfigCreate,
  putAdminApiInfraConfigUpdate,
  unwrapApi,
} from '@/api';
import type { GetAdminApiInfraConfigPage200DataListItem } from '@/api/generated/model/getAdminApiInfraConfigPage200DataListItem';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';
import { buildConfigUpdatePayload } from './payload';

type ConfigRow = GetAdminApiInfraConfigPage200DataListItem;

type ConfigSearchParams = {
  name?: string;
  key?: string;
  category?: string;
};

interface ConfigFormValues {
  category: string;
  name: string;
  key: string;
  value: string;
  visible: boolean;
  remark: string;
}

const INITIAL_CONFIG_FORM: ConfigFormValues = {
  category: 'system',
  name: '',
  key: '',
  value: '',
  visible: true,
  remark: '',
};

interface ConfigFormContentProps {
  initialValues: ConfigFormValues;
  isEdit: boolean;
  editingHidden: boolean;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: ConfigFormValues) => Promise<void>;
}

function ConfigFormContent({
  initialValues,
  isEdit,
  editingHidden,
  submitting,
  onCancel,
  onSubmit,
}: ConfigFormContentProps) {
  const [form] = Form.useForm<ConfigFormValues>();

  return (
    <Form<ConfigFormValues>
      form={form}
      labelCol={{ span: 5 }}
      wrapperCol={{ span: 19 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item
        label="分类"
        name="category"
        rules={[{ required: true, message: '请输入分类' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="参数名称"
        name="name"
        rules={[{ required: true, message: '请输入名称' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="参数键名"
        name="key"
        rules={[{ required: true, message: '请输入键名' }]}
      >
        <Input disabled={isEdit} />
      </Form.Item>
      <Form.Item
        label="参数值"
        name="value"
        dependencies={['visible']}
        rules={[
          ({ getFieldValue }) => ({
            validator: async (_, val) => {
              const visible = Boolean(getFieldValue('visible'));
              if (editingHidden && !visible && !String(val ?? '').trim()) {
                return;
              }
              if (!String(val ?? '').trim()) {
                throw new Error('请输入值');
              }
            },
          }),
        ]}
      >
        <Input placeholder={editingHidden ? '留空则保留原隐藏值' : undefined} />
      </Form.Item>
      <Form.Item label="前端可见" name="visible" valuePropName="checked">
        <Switch />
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

export default function InfraConfigPage() {
  const actionRef = useRef<ActionType | undefined>(undefined);

  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canCreate = hasPermission('infra:config:create');
  const canUpdate = hasPermission('infra:config:update');
  const canDelete = hasPermission('infra:config:delete');

  const [submitting, setSubmitting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [dialogTitle, setDialogTitle] = useState('新增参数配置');
  const [editingId, setEditingId] = useState(0);
  const [editingHidden, setEditingHidden] = useState(false);
  const [modalInitialValues, setModalInitialValues] =
    useState<ConfigFormValues>(INITIAL_CONFIG_FORM);

  const openCreate = () => {
    setEditingId(0);
    setEditingHidden(false);
    setDialogTitle('新增参数配置');
    setModalInitialValues(INITIAL_CONFIG_FORM);
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  };

  const openEdit = useCallback((row: ConfigRow) => {
    setEditingId(row.id);
    setEditingHidden(!row.visible);
    setDialogTitle('编辑参数配置');
    setModalInitialValues({
      category: row.category ?? 'system',
      name: row.name ?? '',
      key: row.key ?? '',
      value: row.visible ? (row.value ?? '') : '',
      visible: row.visible,
      remark: row.remark ?? '',
    });
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }, []);

  const closeDialog = () => {
    setDialogOpen(false);
  };

  const handleSubmit = async (values: ConfigFormValues) => {
    setSubmitting(true);
    try {
      if (editingId) {
        await unwrapApi(
          putAdminApiInfraConfigUpdate(
            buildConfigUpdatePayload(
              {
                id: editingId,
                category: values.category,
                name: values.name,
                value: values.value ?? '',
                visible: Boolean(values.visible),
                remark: values.remark ?? '',
              },
              editingHidden
            )
          )
        );
        getFeedback().message.success('配置已更新');
      } else {
        await unwrapApi(
          postAdminApiInfraConfigCreate({
            category: values.category,
            name: values.name,
            key: values.key,
            value: values.value,
            visible: Boolean(values.visible),
            remark: values.remark ?? '',
          })
        );
        getFeedback().message.success('配置已创建');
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
      await unwrapApi(deleteAdminApiInfraConfigDelete({ id }));
      getFeedback().message.success('删除成功');
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const columns = useMemo<ProColumns<ConfigRow>[]>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 75,
        hideInSearch: true,
      },
      {
        title: '分类',
        dataIndex: 'category',
        width: 110,
        order: 1,
        fieldProps: {
          placeholder: '分类',
          allowClear: true,
        },
      },
      {
        title: '参数名称',
        dataIndex: 'name',
        width: 180,
        order: 3,
        fieldProps: {
          placeholder: '参数名称',
          allowClear: true,
        },
      },
      {
        title: '参数键名',
        dataIndex: 'key',
        width: 220,
        order: 2,
        ellipsis: true,
        fieldProps: {
          placeholder: '参数键名',
          allowClear: true,
        },
      },
      {
        title: '参数值',
        dataIndex: 'value',
        ellipsis: true,
        hideInSearch: true,
      },
      {
        title: '前端可见',
        dataIndex: 'visible',
        width: 95,
        hideInSearch: true,
        render: (_, row) => (
          <Tag color={row.visible ? 'success' : 'default'}>{row.visible ? '可见' : '隐藏'}</Tag>
        ),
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
                title="确认删除该参数？"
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
      <ProTable<ConfigRow, ConfigSearchParams>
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
              getAdminApiInfraConfigPage({
                pageNo: params.current ?? 1,
                pageSize: params.pageSize ?? 10,
                name: params.name || undefined,
                key: params.key || undefined,
                category: params.category || undefined,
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
                  新增参数
                </Button>,
              ]
            : []
        }
      />

      <Modal
        open={dialogOpen}
        title={dialogTitle}
        width={480}
        footer={null}
        destroyOnHidden
        onCancel={closeDialog}
        afterClose={() => {
          setEditingId(0);
          setEditingHidden(false);
        }}
      >
        <ConfigFormContent
          key={dialogKey}
          initialValues={modalInitialValues}
          isEdit={editingId > 0}
          editingHidden={editingHidden}
          submitting={submitting}
          onCancel={closeDialog}
          onSubmit={handleSubmit}
        />
      </Modal>
    </>
  );
}
