import { useCallback, useEffect, useMemo, useRef, useState, type Key, type ReactNode } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { ProTable, type ActionType, type ProColumns } from '@ant-design/pro-components';
import {
  Button,
  Card,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Radio,
  Select,
  Tabs,
  Tree,
  type TreeDataNode,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import {
  deleteAdminApiSystemTenantDelete,
  deleteAdminApiSystemTenantPackageDelete,
  getAdminApiSystemMenuSimpleList,
  getAdminApiSystemTenantPackagePage,
  getAdminApiSystemTenantPackageSimpleList,
  getAdminApiSystemTenantPage,
  postAdminApiSystemTenantCreate,
  postAdminApiSystemTenantPackageCreate,
  putAdminApiSystemTenantPackageUpdate,
  putAdminApiSystemTenantUpdate,
  unwrapApi,
} from '@/api';
import type { GetAdminApiSystemMenuSimpleList200DataItem } from '@/api/generated/model/getAdminApiSystemMenuSimpleList200DataItem';
import type { GetAdminApiSystemTenantPackagePage200DataListItem } from '@/api/generated/model/getAdminApiSystemTenantPackagePage200DataListItem';
import type { GetAdminApiSystemTenantPackageSimpleList200DataItem } from '@/api/generated/model/getAdminApiSystemTenantPackageSimpleList200DataItem';
import type { GetAdminApiSystemTenantPage200DataListItem } from '@/api/generated/model/getAdminApiSystemTenantPage200DataListItem';
import { DictTag } from '@/components/DictTag';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';

type TenantRow = GetAdminApiSystemTenantPage200DataListItem;
type PackageRow = GetAdminApiSystemTenantPackagePage200DataListItem;
type PackageOption = GetAdminApiSystemTenantPackageSimpleList200DataItem;
type FlatMenuNode = GetAdminApiSystemMenuSimpleList200DataItem;

type TenantSearchParams = {
  name?: string;
};

interface TenantFormValues {
  name: string;
  packageId: number;
  contactName: string;
  contactMobile: string;
  accountCount: number;
  expireTime: Dayjs;
  domain: string;
  adminUsername?: string;
  adminPassword?: string;
  status: number;
}

interface PackageFormValues {
  name: string;
  status: number;
  remark: string;
}

const DEFAULT_EXPIRE_DATE = '2099-12-31';
const DEFAULT_EXPIRE_TIME = `${DEFAULT_EXPIRE_DATE}T00:00:00.000Z`;

function createInitialTenantForm(): TenantFormValues {
  return {
    name: '',
    packageId: 1,
    contactName: '',
    contactMobile: '',
    accountCount: 100,
    expireTime: dayjs(DEFAULT_EXPIRE_DATE),
    domain: '',
    adminUsername: '',
    adminPassword: '',
    status: 0,
  };
}

const INITIAL_PACKAGE_FORM: PackageFormValues = {
  name: '',
  status: 0,
  remark: '',
};

function buildMenuTreeData(items: FlatMenuNode[]): TreeDataNode[] {
  const map = new Map<number, TreeDataNode & { parentId: number }>();
  const roots: TreeDataNode[] = [];
  for (const item of items) {
    map.set(item.id, {
      key: item.id,
      title: item.name,
      parentId: item.parentId,
      children: [],
    });
  }
  for (const node of map.values()) {
    if (!node.parentId || !map.has(node.parentId)) {
      roots.push(node);
    } else {
      map.get(node.parentId)!.children!.push(node);
    }
  }
  return roots;
}

function toDayjsValue(iso?: string): Dayjs {
  const datePart = iso?.slice(0, 10) ?? '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    const parsed = dayjs(datePart);
    if (parsed.isValid()) return parsed;
  }
  return dayjs(DEFAULT_EXPIRE_DATE);
}

interface TenantFormContentProps {
  initialValues: TenantFormValues;
  isEdit: boolean;
  packageOptions: PackageOption[];
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: TenantFormValues) => Promise<void>;
}

function TenantFormContent({
  initialValues,
  isEdit,
  packageOptions,
  submitting,
  onCancel,
  onSubmit,
}: TenantFormContentProps) {
  const [form] = Form.useForm<TenantFormValues>();

  return (
    <Form<TenantFormValues>
      form={form}
      labelCol={{ span: 6 }}
      wrapperCol={{ span: 18 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item
        label="租户名称"
        name="name"
        rules={[{ required: true, message: '请输入租户名称' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="租户套餐"
        name="packageId"
        rules={[{ required: true, message: '请选择套餐' }]}
      >
        <Select
          options={packageOptions.map((pkg) => ({ label: pkg.name, value: pkg.id }))}
          placeholder="请选择套餐"
        />
      </Form.Item>
      <div className="grid grid-cols-2 gap-x-4">
        <Form.Item label="联系人" name="contactName" labelCol={{ span: 9 }} wrapperCol={{ span: 15 }}>
          <Input />
        </Form.Item>
        <Form.Item label="联系电话" name="contactMobile" labelCol={{ span: 9 }} wrapperCol={{ span: 15 }}>
          <Input />
        </Form.Item>
        <Form.Item label="账号额度" name="accountCount" labelCol={{ span: 9 }} wrapperCol={{ span: 15 }}>
          <InputNumber min={1} max={99999} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item
          label="过期时间"
          name="expireTime"
          labelCol={{ span: 9 }}
          wrapperCol={{ span: 15 }}
          rules={[{ required: true, message: '请选择过期时间' }]}
        >
          <DatePicker style={{ width: '100%' }} />
        </Form.Item>
      </div>
      <Form.Item label="绑定域名" name="domain">
        <Input placeholder="可选，如 tenant-a.example.com" />
      </Form.Item>
      {!isEdit ? (
        <div className="grid grid-cols-2 gap-x-4">
          <Form.Item
            label="初始管理员"
            name="adminUsername"
            labelCol={{ span: 9 }}
            wrapperCol={{ span: 15 }}
          >
            <Input placeholder="可选，如 admin" />
          </Form.Item>
          <Form.Item
            label="管理员密码"
            name="adminPassword"
            labelCol={{ span: 9 }}
            wrapperCol={{ span: 15 }}
          >
            <Input.Password placeholder="至少6位" />
          </Form.Item>
        </div>
      ) : null}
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

interface PackageFormContentProps {
  initialValues: PackageFormValues;
  initialMenuIds: number[];
  menuTreeData: TreeDataNode[];
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: PackageFormValues, menuIds: number[]) => Promise<void>;
}

function PackageFormContent({
  initialValues,
  initialMenuIds,
  menuTreeData,
  submitting,
  onCancel,
  onSubmit,
}: PackageFormContentProps) {
  const [form] = Form.useForm<PackageFormValues>();
  const [checkedKeys, setCheckedKeys] = useState<number[]>(initialMenuIds);

  const handleCheck = (checked: Key[] | { checked: Key[]; halfChecked: Key[] }) => {
    const nextKeys = Array.isArray(checked) ? checked : checked.checked;
    setCheckedKeys(nextKeys.map(Number));
  };

  return (
    <Form<PackageFormValues>
      form={form}
      labelCol={{ span: 5 }}
      wrapperCol={{ span: 19 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values, checkedKeys)}
      className="mt-4"
    >
      <Form.Item
        label="套餐名称"
        name="name"
        rules={[{ required: true, message: '请输入套餐名称' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item label="包含菜单">
        <div className="w-full border border-solid border-slate-200 dark:border-slate-700 rounded p-2 max-h-64 overflow-y-auto">
          <Tree
            checkable
            blockNode
            defaultExpandAll
            checkStrictly
            treeData={menuTreeData}
            checkedKeys={{ checked: checkedKeys, halfChecked: [] }}
            onCheck={handleCheck}
          />
        </div>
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

export default function SystemTenantPage() {
  const tenantActionRef = useRef<ActionType | undefined>(undefined);
  const pkgActionRef = useRef<ActionType | undefined>(undefined);

  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canCreate = hasPermission('system:tenant:create');
  const canUpdate = hasPermission('system:tenant:update');
  const canDelete = hasPermission('system:tenant:delete');

  const [submitting, setSubmitting] = useState(false);
  const [packageOptions, setPackageOptions] = useState<PackageOption[]>([]);
  const [menuTreeData, setMenuTreeData] = useState<TreeDataNode[]>([]);

  const [tenantDialogOpen, setTenantDialogOpen] = useState(false);
  const [tenantDialogKey, setTenantDialogKey] = useState(0);
  const [tenantDialogTitle, setTenantDialogTitle] = useState('新增租户');
  const [editingTenantId, setEditingTenantId] = useState(0);
  const [editingTenantRemark, setEditingTenantRemark] = useState('');
  const [tenantInitialValues, setTenantInitialValues] = useState<TenantFormValues>(
    createInitialTenantForm
  );

  const [pkgDialogOpen, setPkgDialogOpen] = useState(false);
  const [pkgDialogKey, setPkgDialogKey] = useState(0);
  const [pkgDialogTitle, setPkgDialogTitle] = useState('新增套餐');
  const [editingPkgId, setEditingPkgId] = useState(0);
  const [pkgInitialValues, setPkgInitialValues] = useState<PackageFormValues>(INITIAL_PACKAGE_FORM);
  const [pkgInitialMenuIds, setPkgInitialMenuIds] = useState<number[]>([]);

  const loadPackages = useCallback(async () => {
    try {
      const list = await unwrapApi(getAdminApiSystemTenantPackageSimpleList());
      setPackageOptions(list);
    } catch {
      setPackageOptions([]);
    }
  }, []);

  const loadMenus = useCallback(async () => {
    try {
      const flat = await unwrapApi(getAdminApiSystemMenuSimpleList());
      setMenuTreeData(buildMenuTreeData(flat));
    } catch {
      setMenuTreeData([]);
    }
  }, []);

  useEffect(() => {
    void loadPackages();
    void loadMenus();
  }, [loadMenus, loadPackages]);

  const pkgName = useCallback(
    (id: number) => packageOptions.find((pkg) => pkg.id === id)?.name ?? `#${id}`,
    [packageOptions]
  );

  const openTenantCreate = () => {
    setEditingTenantId(0);
    setEditingTenantRemark('');
    setTenantDialogTitle('新增租户');
    setTenantInitialValues(createInitialTenantForm());
    setTenantDialogKey((k) => k + 1);
    setTenantDialogOpen(true);
  };

  const openTenantEdit = useCallback((row: TenantRow) => {
    setEditingTenantId(row.id);
    setEditingTenantRemark(row.remark ?? '');
    setTenantDialogTitle('编辑租户');
    setTenantInitialValues({
      name: row.name ?? '',
      packageId: row.packageId ?? 1,
      contactName: row.contactName ?? '',
      contactMobile: row.contactMobile ?? '',
      accountCount: row.accountCount ?? 100,
      expireTime: toDayjsValue(row.expireTime),
      domain: row.domain ?? '',
      adminUsername: '',
      adminPassword: '',
      status: row.status ?? 0,
    });
    setTenantDialogKey((k) => k + 1);
    setTenantDialogOpen(true);
  }, []);

  const closeTenantDialog = () => {
    setTenantDialogOpen(false);
  };

  const handleSubmitTenant = async (values: TenantFormValues) => {
    const expireTime = values.expireTime
      ? values.expireTime.format('YYYY-MM-DD[T]00:00:00.000[Z]')
      : DEFAULT_EXPIRE_TIME;
    setSubmitting(true);
    try {
      if (editingTenantId) {
        await unwrapApi(
          putAdminApiSystemTenantUpdate({
            id: editingTenantId,
            name: values.name,
            packageId: values.packageId,
            contactName: values.contactName ?? '',
            contactMobile: values.contactMobile ?? '',
            domain: values.domain ?? '',
            accountCount: values.accountCount ?? 100,
            status: values.status ?? 0,
            expireTime,
            remark: editingTenantRemark,
          })
        );
        getFeedback().message.success('租户已更新');
      } else {
        await unwrapApi(
          postAdminApiSystemTenantCreate({
            name: values.name,
            packageId: values.packageId,
            contactName: values.contactName ?? '',
            contactMobile: values.contactMobile ?? '',
            domain: values.domain ?? '',
            accountCount: values.accountCount ?? 100,
            status: values.status ?? 0,
            expireTime,
            remark: '',
            adminUsername: values.adminUsername?.trim() || undefined,
            adminPassword: values.adminPassword || undefined,
          })
        );
        getFeedback().message.success('租户已创建');
      }
      closeTenantDialog();
      await tenantActionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteTenant = useCallback(async (id: number) => {
    try {
      await unwrapApi(deleteAdminApiSystemTenantDelete({ id }));
      getFeedback().message.success('删除成功');
      await tenantActionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const ensureMenusLoaded = useCallback(async () => {
    if (menuTreeData.length === 0) {
      await loadMenus();
    }
  }, [loadMenus, menuTreeData.length]);

  const openPkgCreate = async () => {
    await ensureMenusLoaded();
    setEditingPkgId(0);
    setPkgDialogTitle('新增套餐');
    setPkgInitialValues(INITIAL_PACKAGE_FORM);
    setPkgInitialMenuIds([]);
    setPkgDialogKey((k) => k + 1);
    setPkgDialogOpen(true);
  };

  const openPkgEdit = useCallback(
    async (row: PackageRow) => {
      await ensureMenusLoaded();
      setEditingPkgId(row.id);
      setPkgDialogTitle('编辑套餐');
      setPkgInitialValues({
        name: row.name ?? '',
        status: row.status ?? 0,
        remark: row.remark ?? '',
      });
      setPkgInitialMenuIds([...(row.menuIds ?? [])]);
      setPkgDialogKey((k) => k + 1);
      setPkgDialogOpen(true);
    },
    [ensureMenusLoaded]
  );

  const closePkgDialog = () => {
    setPkgDialogOpen(false);
  };

  const handleSubmitPkg = async (values: PackageFormValues, menuIds: number[]) => {
    setSubmitting(true);
    try {
      if (editingPkgId) {
        await unwrapApi(
          putAdminApiSystemTenantPackageUpdate({
            id: editingPkgId,
            name: values.name,
            status: values.status ?? 0,
            menuIds,
            remark: values.remark ?? '',
          })
        );
        getFeedback().message.success('套餐已更新');
      } else {
        await unwrapApi(
          postAdminApiSystemTenantPackageCreate({
            name: values.name,
            status: values.status ?? 0,
            menuIds,
            remark: values.remark ?? '',
          })
        );
        getFeedback().message.success('套餐已创建');
      }
      closePkgDialog();
      await Promise.all([loadPackages(), pkgActionRef.current?.reload()]);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePkg = useCallback(
    async (id: number) => {
      try {
        await unwrapApi(deleteAdminApiSystemTenantPackageDelete({ id }));
        getFeedback().message.success('删除成功');
        await Promise.all([loadPackages(), pkgActionRef.current?.reload()]);
      } catch {
        // Request interceptor surfaces error notification.
      }
    },
    [loadPackages]
  );

  const tenantColumns = useMemo<ProColumns<TenantRow>[]>(
    () => [
      {
        title: '租户ID',
        dataIndex: 'id',
        width: 80,
        hideInSearch: true,
      },
      {
        title: '租户名称',
        dataIndex: 'name',
        width: 160,
        fieldProps: {
          placeholder: '租户名称',
          allowClear: true,
        },
      },
      {
        title: '套餐',
        dataIndex: 'packageId',
        width: 140,
        hideInSearch: true,
        render: (_, row) => pkgName(row.packageId),
      },
      {
        title: '联系人',
        dataIndex: 'contactName',
        width: 110,
        hideInSearch: true,
      },
      {
        title: '账号额度',
        dataIndex: 'accountCount',
        width: 95,
        hideInSearch: true,
      },
      {
        title: '过期时间',
        dataIndex: 'expireTime',
        width: 120,
        hideInSearch: true,
        render: (_, row) => (row.expireTime ? row.expireTime.slice(0, 10) : '-'),
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 85,
        hideInSearch: true,
        render: (_, row) => <DictTag type="sys_common_status" value={row.status} />,
      },
      {
        title: '操作',
        valueType: 'option',
        width: 150,
        fixed: 'right',
        render: (_, row) => {
          const actions: ReactNode[] = [];
          if (canUpdate) {
            actions.push(
              <Button key="edit" type="link" size="small" onClick={() => openTenantEdit(row)}>
                编辑
              </Button>
            );
          }
          if (canDelete) {
            actions.push(
              <Popconfirm
                key="delete"
                title="确认删除该租户？"
                disabled={row.id === 1}
                onConfirm={() => void handleDeleteTenant(row.id)}
              >
                <Button type="link" size="small" danger disabled={row.id === 1}>
                  删除
                </Button>
              </Popconfirm>
            );
          }
          return actions;
        },
      },
    ],
    [canDelete, canUpdate, handleDeleteTenant, openTenantEdit, pkgName]
  );

  const packageColumns = useMemo<ProColumns<PackageRow>[]>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 75,
      },
      {
        title: '套餐名称',
        dataIndex: 'name',
        width: 180,
      },
      {
        title: '菜单权限数',
        dataIndex: 'menuIds',
        width: 110,
        render: (_, row) => `${row.menuIds.length} 项`,
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 85,
        render: (_, row) => <DictTag type="sys_common_status" value={row.status} />,
      },
      {
        title: '备注',
        dataIndex: 'remark',
        ellipsis: true,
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
              <Button key="edit" type="link" size="small" onClick={() => void openPkgEdit(row)}>
                编辑
              </Button>
            );
          }
          if (canDelete) {
            actions.push(
              <Popconfirm
                key="delete"
                title="确认删除套餐？"
                disabled={row.id === 1}
                onConfirm={() => void handleDeletePkg(row.id)}
              >
                <Button type="link" size="small" danger disabled={row.id === 1}>
                  删除
                </Button>
              </Popconfirm>
            );
          }
          return actions;
        },
      },
    ],
    [canDelete, canUpdate, handleDeletePkg, openPkgEdit]
  );

  return (
    <>
      <Card variant="borderless" className="shadow-sm">
        <Tabs
          defaultActiveKey="tenant"
          items={[
            {
              key: 'tenant',
              label: '租户列表',
              children: (
                <ProTable<TenantRow, TenantSearchParams>
                  rowKey="id"
                  ghost
                  actionRef={tenantActionRef}
                  columns={tenantColumns}
                  scroll={{ x: 960 }}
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
                        getAdminApiSystemTenantPage({
                          pageNo: params.current ?? 1,
                          pageSize: params.pageSize ?? 10,
                          name: params.name || undefined,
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
                          <Button
                            key="create"
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={openTenantCreate}
                          >
                            新增租户
                          </Button>,
                        ]
                      : []
                  }
                />
              ),
            },
            {
              key: 'package',
              label: '租户套餐',
              children: (
                <ProTable<PackageRow>
                  rowKey="id"
                  ghost
                  actionRef={pkgActionRef}
                  columns={packageColumns}
                  scroll={{ x: 800 }}
                  search={false}
                  options={{ setting: true, reload: true, density: true, fullScreen: false }}
                  pagination={{ defaultPageSize: 10, showSizeChanger: true }}
                  request={async (params) => {
                    try {
                      const res = await unwrapApi(
                        getAdminApiSystemTenantPackagePage({
                          pageNo: params.current ?? 1,
                          pageSize: params.pageSize ?? 10,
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
                          <Button
                            key="create"
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => void openPkgCreate()}
                          >
                            新增套餐
                          </Button>,
                        ]
                      : []
                  }
                />
              ),
            },
          ]}
        />
      </Card>

      <Modal
        open={tenantDialogOpen}
        title={tenantDialogTitle}
        width={560}
        footer={null}
        destroyOnHidden
        onCancel={closeTenantDialog}
      >
        <TenantFormContent
          key={tenantDialogKey}
          initialValues={tenantInitialValues}
          isEdit={editingTenantId > 0}
          packageOptions={packageOptions}
          submitting={submitting}
          onCancel={closeTenantDialog}
          onSubmit={handleSubmitTenant}
        />
      </Modal>

      <Modal
        open={pkgDialogOpen}
        title={pkgDialogTitle}
        width={520}
        footer={null}
        destroyOnHidden
        onCancel={closePkgDialog}
      >
        <PackageFormContent
          key={pkgDialogKey}
          initialValues={pkgInitialValues}
          initialMenuIds={pkgInitialMenuIds}
          menuTreeData={menuTreeData}
          submitting={submitting}
          onCancel={closePkgDialog}
          onSubmit={handleSubmitPkg}
        />
      </Modal>
    </>
  );
}
