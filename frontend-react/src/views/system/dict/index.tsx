import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { ProTable, type ActionType, type ProColumns } from '@ant-design/pro-components';
import {
  Button,
  Drawer,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Radio,
  Select,
  Space,
  Table,
  Tag,
  type TableColumnsType,
} from 'antd';
import {
  deleteAdminApiSystemDictDataDelete,
  deleteAdminApiSystemDictTypeDelete,
  getAdminApiSystemDictDataPage,
  getAdminApiSystemDictTypePage,
  postAdminApiSystemDictDataCreate,
  postAdminApiSystemDictRefreshCache,
  postAdminApiSystemDictTypeCreate,
  putAdminApiSystemDictDataUpdate,
  putAdminApiSystemDictTypeUpdate,
  unwrapApi,
} from '@/api';
import { DictTag, mapDictColor } from '@/components/DictTag';
import { useDictStore } from '@/store/dict';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';

interface DictTypeRow {
  id: number;
  name: string;
  type: string;
  status: number;
  remark: string;
}

type DictTypeSearchParams = {
  name?: string;
  type?: string;
};

interface DictTypeFormValues {
  name: string;
  type: string;
  status: number;
  remark: string;
}

interface DictDataRow {
  id: number;
  dictType: string;
  label: string;
  value: string;
  colorType: string;
  cssClass: string;
  sort: number;
  status: number;
  remark: string;
}

interface DictDataFormValues {
  label: string;
  value: string;
  colorType?: string;
  cssClass: string;
  sort: number;
  status: number;
  remark: string;
}

const INITIAL_TYPE_FORM: DictTypeFormValues = {
  name: '',
  type: '',
  status: 0,
  remark: '',
};

const INITIAL_DATA_FORM: DictDataFormValues = {
  label: '',
  value: '',
  colorType: undefined,
  cssClass: '',
  sort: 0,
  status: 0,
  remark: '',
};

const COLOR_TYPE_OPTIONS = [
  { label: '主色 (primary)', value: 'primary' },
  { label: '成功 (success)', value: 'success' },
  { label: '信息 (info)', value: 'info' },
  { label: '警告 (warning)', value: 'warning' },
  { label: '危险 (danger)', value: 'danger' },
];

interface DictTypeFormContentProps {
  initialValues: DictTypeFormValues;
  typeDisabled: boolean;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: DictTypeFormValues) => Promise<void>;
}

function DictTypeFormContent({
  initialValues,
  typeDisabled,
  submitting,
  onCancel,
  onSubmit,
}: DictTypeFormContentProps) {
  const [form] = Form.useForm<DictTypeFormValues>();

  return (
    <Form<DictTypeFormValues>
      form={form}
      labelCol={{ span: 5 }}
      wrapperCol={{ span: 19 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item
        label="字典名称"
        name="name"
        rules={[{ required: true, message: '请输入字典名称' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="字典类型"
        name="type"
        rules={[{ required: true, message: '请输入字典类型' }]}
      >
        <Input disabled={typeDisabled} placeholder="如 sys_common_status" />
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

interface DictDataFormContentProps {
  initialValues: DictDataFormValues;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: DictDataFormValues) => Promise<void>;
}

function DictDataFormContent({
  initialValues,
  submitting,
  onCancel,
  onSubmit,
}: DictDataFormContentProps) {
  const [form] = Form.useForm<DictDataFormValues>();

  return (
    <Form<DictDataFormValues>
      form={form}
      labelCol={{ span: 5 }}
      wrapperCol={{ span: 19 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item
        label="标签"
        name="label"
        rules={[{ required: true, message: '请输入标签' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="键值"
        name="value"
        rules={[{ required: true, message: '请输入键值' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item label="标签颜色" name="colorType">
        <Select allowClear options={COLOR_TYPE_OPTIONS} placeholder="请选择" />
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
      <div className="flex justify-end gap-2 mt-6">
        <Button onClick={onCancel}>取消</Button>
        <Button type="primary" htmlType="submit" loading={submitting}>
          保存
        </Button>
      </div>
    </Form>
  );
}

export default function SystemDictPage() {
  const actionRef = useRef<ActionType | undefined>(undefined);
  const dataReqSeqRef = useRef(0);

  const invalidateDict = useDictStore((state) => state.invalidate);
  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canCreate = hasPermission('system:dict:create');
  const canUpdate = hasPermission('system:dict:update');
  const canDelete = hasPermission('system:dict:delete');

  const [typeSubmitting, setTypeSubmitting] = useState(false);
  const [typeDialogOpen, setTypeDialogOpen] = useState(false);
  const [typeDialogKey, setTypeDialogKey] = useState(0);
  const [typeDialogTitle, setTypeDialogTitle] = useState('新增字典类型');
  const [editingTypeId, setEditingTypeId] = useState(0);
  const [typeInitialValues, setTypeInitialValues] = useState<DictTypeFormValues>(INITIAL_TYPE_FORM);

  const [dataDrawerOpen, setDataDrawerOpen] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [activeDictType, setActiveDictType] = useState<DictTypeRow | null>(null);
  const [dataList, setDataList] = useState<DictDataRow[]>([]);

  const [dataSubmitting, setDataSubmitting] = useState(false);
  const [dataDialogOpen, setDataDialogOpen] = useState(false);
  const [dataDialogKey, setDataDialogKey] = useState(0);
  const [dataDialogTitle, setDataDialogTitle] = useState('新增字典项');
  const [editingDataId, setEditingDataId] = useState(0);
  const [dataInitialValues, setDataInitialValues] = useState<DictDataFormValues>(INITIAL_DATA_FORM);

  const fetchDictData = useCallback(async (dictType: string) => {
    const seq = ++dataReqSeqRef.current;
    setDataLoading(true);
    try {
      const res = await unwrapApi(
        getAdminApiSystemDictDataPage({
          dictType,
          pageNo: 1,
          pageSize: 100,
        })
      );
      if (dataReqSeqRef.current === seq) {
        setDataList(res.list);
      }
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      if (dataReqSeqRef.current === seq) {
        setDataLoading(false);
      }
    }
  }, []);

  const openDataDrawer = useCallback(
    (row: DictTypeRow) => {
      setActiveDictType(row);
      setDataList([]);
      setDataDrawerOpen(true);
      void fetchDictData(row.type);
    },
    [fetchDictData]
  );

  const openTypeCreate = () => {
    setEditingTypeId(0);
    setTypeDialogTitle('新增字典类型');
    setTypeInitialValues(INITIAL_TYPE_FORM);
    setTypeDialogKey((k) => k + 1);
    setTypeDialogOpen(true);
  };

  const openTypeEdit = useCallback((row: DictTypeRow) => {
    setEditingTypeId(row.id);
    setTypeDialogTitle('编辑字典类型');
    setTypeInitialValues({
      name: row.name ?? '',
      type: row.type ?? '',
      status: row.status ?? 0,
      remark: row.remark ?? '',
    });
    setTypeDialogKey((k) => k + 1);
    setTypeDialogOpen(true);
  }, []);

  const closeTypeDialog = () => {
    setTypeDialogOpen(false);
  };

  const submitType = async (values: DictTypeFormValues) => {
    setTypeSubmitting(true);
    try {
      if (editingTypeId) {
        await unwrapApi(
          putAdminApiSystemDictTypeUpdate({
            id: editingTypeId,
            name: values.name,
            status: values.status ?? 0,
            remark: values.remark ?? '',
          })
        );
        getFeedback().message.success('字典类型已更新');
      } else {
        await unwrapApi(
          postAdminApiSystemDictTypeCreate({
            name: values.name,
            type: values.type,
            status: values.status ?? 0,
            remark: values.remark ?? '',
          })
        );
        getFeedback().message.success('字典类型已创建');
      }
      closeTypeDialog();
      invalidateDict();
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setTypeSubmitting(false);
    }
  };

  const handleDeleteType = useCallback(
    async (id: number) => {
      try {
        await unwrapApi(deleteAdminApiSystemDictTypeDelete({ id }));
        getFeedback().message.success('删除成功');
        invalidateDict();
        if (activeDictType?.id === id) {
          setDataDrawerOpen(false);
        }
        await actionRef.current?.reload();
      } catch {
        // Request interceptor surfaces error notification.
      }
    },
    [activeDictType?.id, invalidateDict]
  );

  const handleRefreshCache = async () => {
    try {
      await unwrapApi(postAdminApiSystemDictRefreshCache());
      invalidateDict();
      getFeedback().message.success('字典缓存已刷新');
    } catch {
      // Request interceptor surfaces error notification.
    }
  };

  const openDataCreate = () => {
    setEditingDataId(0);
    setDataDialogTitle('新增字典项');
    setDataInitialValues(INITIAL_DATA_FORM);
    setDataDialogKey((k) => k + 1);
    setDataDialogOpen(true);
  };

  const openDataEdit = useCallback((row: DictDataRow) => {
    setEditingDataId(row.id);
    setDataDialogTitle('编辑字典项');
    setDataInitialValues({
      label: row.label ?? '',
      value: row.value ?? '',
      colorType: row.colorType || undefined,
      cssClass: row.cssClass ?? '',
      sort: row.sort ?? 0,
      status: row.status ?? 0,
      remark: row.remark ?? '',
    });
    setDataDialogKey((k) => k + 1);
    setDataDialogOpen(true);
  }, []);

  const closeDataDialog = () => {
    setDataDialogOpen(false);
  };

  const submitData = async (values: DictDataFormValues) => {
    if (!activeDictType) return;
    const payload = {
      label: values.label,
      value: values.value,
      colorType: values.colorType ?? '',
      cssClass: dataInitialValues.cssClass,
      sort: values.sort ?? 0,
      status: values.status ?? 0,
      remark: dataInitialValues.remark,
    };
    setDataSubmitting(true);
    try {
      if (editingDataId) {
        await unwrapApi(putAdminApiSystemDictDataUpdate({ id: editingDataId, ...payload }));
        getFeedback().message.success('字典项已更新');
      } else {
        await unwrapApi(
          postAdminApiSystemDictDataCreate({ ...payload, dictType: activeDictType.type })
        );
        getFeedback().message.success('字典项已创建');
      }
      closeDataDialog();
      invalidateDict(activeDictType.type);
      await fetchDictData(activeDictType.type);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setDataSubmitting(false);
    }
  };

  const handleDeleteData = useCallback(
    async (id: number) => {
      try {
        await unwrapApi(deleteAdminApiSystemDictDataDelete({ id }));
        getFeedback().message.success('删除成功');
        if (activeDictType) {
          invalidateDict(activeDictType.type);
          await fetchDictData(activeDictType.type);
        }
      } catch {
        // Request interceptor surfaces error notification.
      }
    },
    [activeDictType, fetchDictData, invalidateDict]
  );

  const typeColumns = useMemo<ProColumns<DictTypeRow>[]>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 75,
        hideInSearch: true,
      },
      {
        title: '字典名称',
        dataIndex: 'name',
        width: 160,
        order: 2,
        fieldProps: {
          placeholder: '字典名称',
          allowClear: true,
        },
      },
      {
        title: '字典类型',
        dataIndex: 'type',
        width: 200,
        order: 1,
        fieldProps: {
          placeholder: '字典类型',
          allowClear: true,
        },
        render: (_, row) => (
          <Button type="link" size="small" className="!px-0" onClick={() => openDataDrawer(row)}>
            {row.type}
          </Button>
        ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 90,
        hideInSearch: true,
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
        width: 200,
        fixed: 'right',
        render: (_, row) => {
          const actions: ReactNode[] = [
            <Button key="data" type="link" size="small" onClick={() => openDataDrawer(row)}>
              字典数据
            </Button>,
          ];
          if (canUpdate) {
            actions.push(
              <Button key="edit" type="link" size="small" onClick={() => openTypeEdit(row)}>
                编辑
              </Button>
            );
          }
          if (canDelete) {
            actions.push(
              <Popconfirm
                key="delete"
                title="确认删除该字典类型？"
                onConfirm={() => void handleDeleteType(row.id)}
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
    [canDelete, canUpdate, handleDeleteType, openDataDrawer, openTypeEdit]
  );

  const dataColumns = useMemo<TableColumnsType<DictDataRow>>(
    () => [
      {
        title: '标签',
        dataIndex: 'label',
        width: 120,
      },
      {
        title: '键值',
        dataIndex: 'value',
        width: 100,
      },
      {
        title: '样式',
        dataIndex: 'colorType',
        width: 100,
        render: (colorType: string) => (
          <Tag color={mapDictColor(colorType)}>{colorType || 'default'}</Tag>
        ),
      },
      {
        title: '排序',
        dataIndex: 'sort',
        width: 65,
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 80,
        render: (status: number) => (
          <Tag color={status === 0 ? 'success' : 'error'}>
            {status === 0 ? '正常' : '停用'}
          </Tag>
        ),
      },
      {
        title: '操作',
        key: 'action',
        width: 120,
        render: (_, row) => (
          <Space size={0}>
            {canUpdate ? (
              <Button type="link" size="small" onClick={() => openDataEdit(row)}>
                编辑
              </Button>
            ) : null}
            {canDelete ? (
              <Popconfirm title="确认删除？" onConfirm={() => void handleDeleteData(row.id)}>
                <Button type="link" size="small" danger>
                  删除
                </Button>
              </Popconfirm>
            ) : null}
          </Space>
        ),
      },
    ],
    [canDelete, canUpdate, handleDeleteData, openDataEdit]
  );

  return (
    <>
      <ProTable<DictTypeRow, DictTypeSearchParams>
        rowKey="id"
        actionRef={actionRef}
        columns={typeColumns}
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
              getAdminApiSystemDictTypePage({
                pageNo: params.current ?? 1,
                pageSize: params.pageSize ?? 10,
                name: params.name || undefined,
                type: params.type || undefined,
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
        toolBarRender={() => {
          const items: ReactNode[] = [];
          if (canCreate) {
            items.push(
              <Button key="create" type="primary" icon={<PlusOutlined />} onClick={openTypeCreate}>
                新增字典类型
              </Button>
            );
          }
          if (canUpdate) {
            items.push(
              <Button
                key="refresh-cache"
                icon={<ReloadOutlined />}
                onClick={() => void handleRefreshCache()}
              >
                刷新字典缓存
              </Button>
            );
          }
          return items;
        }}
      />

      <Modal
        open={typeDialogOpen}
        title={typeDialogTitle}
        width={460}
        footer={null}
        destroyOnHidden
        onCancel={closeTypeDialog}
        afterClose={() => setEditingTypeId(0)}
      >
        <DictTypeFormContent
          key={typeDialogKey}
          initialValues={typeInitialValues}
          typeDisabled={Boolean(editingTypeId)}
          submitting={typeSubmitting}
          onCancel={closeTypeDialog}
          onSubmit={submitType}
        />
      </Modal>

      <Drawer
        open={dataDrawerOpen}
        size={680}
        title={
          activeDictType
            ? `字典项管理 · ${activeDictType.name} (${activeDictType.type})`
            : '字典项管理'
        }
        onClose={() => setDataDrawerOpen(false)}
        afterOpenChange={(open) => {
          if (!open) {
            dataReqSeqRef.current += 1;
            setActiveDictType(null);
            setDataList([]);
            setDataLoading(false);
          }
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          {canCreate ? (
            <Button type="primary" size="small" icon={<PlusOutlined />} onClick={openDataCreate}>
              新增字典项
            </Button>
          ) : (
            <span />
          )}
          <Button
            size="small"
            onClick={() => activeDictType && void fetchDictData(activeDictType.type)}
          >
            刷新
          </Button>
        </div>
        <Table<DictDataRow>
          rowKey="id"
          size="small"
          bordered
          pagination={false}
          loading={dataLoading}
          dataSource={dataList}
          columns={dataColumns}
        />
      </Drawer>

      <Modal
        open={dataDialogOpen}
        title={dataDialogTitle}
        width={440}
        footer={null}
        destroyOnHidden
        onCancel={closeDataDialog}
        afterClose={() => setEditingDataId(0)}
      >
        <DictDataFormContent
          key={dataDialogKey}
          initialValues={dataInitialValues}
          submitting={dataSubmitting}
          onCancel={closeDataDialog}
          onSubmit={submitData}
        />
      </Modal>
    </>
  );
}
