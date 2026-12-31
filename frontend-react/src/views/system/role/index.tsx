import { useCallback, useMemo, useRef, useState, type Key } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { ProTable, type ActionType, type ProColumns } from '@ant-design/pro-components';
import {
  Button,
  Checkbox,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Radio,
  Tree,
  type TreeDataNode,
} from 'antd';
import {
  deleteAdminApiSystemRoleDelete,
  getAdminApiSystemDeptSimpleList,
  getAdminApiSystemMenuSimpleList,
  getAdminApiSystemRoleGet,
  getAdminApiSystemRolePage,
  postAdminApiSystemRoleCreate,
  putAdminApiSystemRoleAssignDataScope,
  putAdminApiSystemRoleAssignMenu,
  putAdminApiSystemRoleUpdate,
  unwrapApi,
} from '@/api';
import { AuthGuard } from '@/components/AuthGuard';
import { DictSelect } from '@/components/DictSelect';
import { DictTag } from '@/components/DictTag';
import { getFeedback } from '@/utils/feedback';
import { splitCheckedForLinkedMode } from '@/views/system/role/menuCheckUtils';

interface RoleItem {
  id: number;
  name: string;
  code: string;
  sort: number;
  status: number;
  dataScope: number;
  dataScopeDeptIds: number[];
  remark: string;
}

type RoleSearchParams = {
  name?: string;
  code?: string;
  status?: number;
};

interface RoleFormValues {
  name: string;
  code: string;
  sort: number;
  status: number;
  remark: string;
}

interface DeptNode {
  id: number;
  name: string;
  children?: DeptNode[];
}

interface FlatMenuNode {
  id: number;
  parentId: number;
  name: string;
}

const INITIAL_ROLE_FORM: RoleFormValues = {
  name: '',
  code: '',
  sort: 0,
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

function toDeptTreeData(nodes: DeptNode[]): TreeDataNode[] {
  return nodes.map((node) => ({
    key: node.id,
    title: node.name,
    children: node.children?.length ? toDeptTreeData(node.children) : undefined,
  }));
}

interface RoleFormContentProps {
  initialValues: RoleFormValues;
  codeDisabled: boolean;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: RoleFormValues) => Promise<void>;
}

function RoleFormContent({
  initialValues,
  codeDisabled,
  submitting,
  onCancel,
  onSubmit,
}: RoleFormContentProps) {
  const [roleForm] = Form.useForm<RoleFormValues>();

  return (
    <Form<RoleFormValues>
      form={roleForm}
      labelCol={{ span: 5 }}
      wrapperCol={{ span: 19 }}
      initialValues={initialValues}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item
        label="角色名称"
        name="name"
        rules={[{ required: true, message: '请输入角色名称' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="角色编码"
        name="code"
        rules={[{ required: true, message: '请输入角色编码' }]}
      >
        <Input disabled={codeDisabled} />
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

export default function SystemRolePage() {
  const actionRef = useRef<ActionType | undefined>(undefined);

  const [submitting, setSubmitting] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [modalInitialValues, setModalInitialValues] = useState<RoleFormValues>(INITIAL_ROLE_FORM);

  const [menuDialogOpen, setMenuDialogOpen] = useState(false);
  const [activeRoleId, setActiveRoleId] = useState(0);
  const [activeRoleName, setActiveRoleName] = useState('');
  const [menuCheckStrictly, setMenuCheckStrictly] = useState(true);
  const [menuTreeData, setMenuTreeData] = useState<TreeDataNode[]>([]);
  const [menuCheckedKeys, setMenuCheckedKeys] = useState<number[]>([]);
  const [menuHalfCheckedKeys, setMenuHalfCheckedKeys] = useState<number[]>([]);

  const [scopeDialogOpen, setScopeDialogOpen] = useState(false);
  const [deptTreeData, setDeptTreeData] = useState<TreeDataNode[]>([]);
  const [dataScope, setDataScope] = useState<number>(1);
  const [scopeDeptIds, setScopeDeptIds] = useState<number[]>([]);

  const openCreate = () => {
    setEditingRole(null);
    setModalInitialValues(INITIAL_ROLE_FORM);
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  };

  const openEdit = useCallback((row: RoleItem) => {
    setEditingRole(row);
    setModalInitialValues({
      name: row.name,
      code: row.code,
      sort: row.sort,
      status: row.status,
      remark: row.remark,
    });
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }, []);

  const closeDialog = () => {
    setDialogOpen(false);
    setEditingRole(null);
  };

  const handleSubmit = async (values: RoleFormValues) => {
    setSubmitting(true);
    try {
      if (editingRole) {
        await unwrapApi(
          putAdminApiSystemRoleUpdate({
            id: editingRole.id,
            name: values.name,
            code: values.code,
            sort: values.sort,
            status: values.status,
            remark: values.remark,
          })
        );
        getFeedback().message.success('角色已更新');
      } else {
        await unwrapApi(
          postAdminApiSystemRoleCreate({
            name: values.name,
            code: values.code,
            sort: values.sort,
            status: values.status,
            remark: values.remark,
          })
        );
        getFeedback().message.success('角色已创建');
      }
      closeDialog();
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSubmitting(false);
    }
  };

  const openAssignMenu = useCallback(async (row: RoleItem) => {
    setActiveRoleId(row.id);
    setActiveRoleName(row.name);
    setMenuCheckStrictly(true);
    try {
      const [flatMenus, detail] = await Promise.all([
        unwrapApi(getAdminApiSystemMenuSimpleList()),
        unwrapApi(getAdminApiSystemRoleGet({ id: row.id })),
      ]);
      setMenuTreeData(buildMenuTreeData(flatMenus));
      setMenuCheckedKeys(detail.menuIds);
      setMenuHalfCheckedKeys([]);
      setMenuDialogOpen(true);
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const handleMenuCheck = (
    checked: Key[] | { checked: Key[]; halfChecked: Key[] },
    info: { halfCheckedKeys?: Key[] }
  ) => {
    if (Array.isArray(checked)) {
      setMenuCheckedKeys(checked.map(Number));
      setMenuHalfCheckedKeys((info.halfCheckedKeys ?? []).map(Number));
    } else {
      setMenuCheckedKeys(checked.checked.map(Number));
      setMenuHalfCheckedKeys(checked.halfChecked.map(Number));
    }
  };

  const saveAssignMenu = async () => {
    setSubmitting(true);
    try {
      const menuIds = menuCheckStrictly
        ? [...new Set(menuCheckedKeys)]
        : [...new Set([...menuCheckedKeys, ...menuHalfCheckedKeys])];
      await unwrapApi(putAdminApiSystemRoleAssignMenu({ roleId: activeRoleId, menuIds }));
      getFeedback().message.success('菜单权限已更新');
      setMenuDialogOpen(false);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSubmitting(false);
    }
  };

  const ensureDeptTree = useCallback(async () => {
    if (deptTreeData.length > 0) return;
    const depts = await unwrapApi(getAdminApiSystemDeptSimpleList());
    setDeptTreeData(toDeptTreeData(depts as DeptNode[]));
  }, [deptTreeData.length]);

  const openDataScope = useCallback(
    async (row: RoleItem) => {
      setActiveRoleId(row.id);
      setActiveRoleName(row.name);
      setDataScope(row.dataScope);
      setScopeDeptIds(row.dataScopeDeptIds ?? []);
      try {
        await ensureDeptTree();
        setScopeDialogOpen(true);
      } catch {
        // Request interceptor surfaces error notification.
      }
    },
    [ensureDeptTree]
  );

  const saveDataScope = async () => {
    setSubmitting(true);
    try {
      await unwrapApi(
        putAdminApiSystemRoleAssignDataScope({
          roleId: activeRoleId,
          dataScope,
          dataScopeDeptIds: dataScope === 2 ? scopeDeptIds : [],
        })
      );
      getFeedback().message.success('数据权限已更新');
      setScopeDialogOpen(false);
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = useCallback(async (id: number) => {
    try {
      await unwrapApi(deleteAdminApiSystemRoleDelete({ id }));
      getFeedback().message.success('删除成功');
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const columns = useMemo<ProColumns<RoleItem>[]>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 75,
        hideInSearch: true,
      },
      {
        title: '角色名称',
        dataIndex: 'name',
        width: 150,
        fieldProps: {
          placeholder: '角色名称',
          allowClear: true,
        },
      },
      {
        title: '角色编码',
        dataIndex: 'code',
        width: 150,
        fieldProps: {
          placeholder: '角色编码',
          allowClear: true,
        },
      },
      {
        title: '数据权限',
        dataIndex: 'dataScope',
        width: 130,
        hideInSearch: true,
        render: (_, row) => <DictTag type="sys_data_scope" value={row.dataScope} />,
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
        width: 260,
        fixed: 'right',
        render: (_, row) => [
          <AuthGuard key="edit" perm="system:role:update">
            <Button type="link" size="small" onClick={() => openEdit(row)}>
              编辑
            </Button>
          </AuthGuard>,
          <AuthGuard key="menu" perm="system:role:update">
            <Button type="link" size="small" onClick={() => void openAssignMenu(row)}>
              菜单权限
            </Button>
          </AuthGuard>,
          <AuthGuard key="scope" perm="system:role:update">
            <Button type="link" size="small" onClick={() => void openDataScope(row)}>
              数据权限
            </Button>
          </AuthGuard>,
          <AuthGuard key="delete" perm="system:role:delete">
            <Popconfirm
              title="确认删除该角色？"
              disabled={row.code === 'super_admin'}
              onConfirm={() => void handleDelete(row.id)}
            >
              <Button type="link" size="small" danger disabled={row.code === 'super_admin'}>
                删除
              </Button>
            </Popconfirm>
          </AuthGuard>,
        ],
      },
    ],
    [handleDelete, openAssignMenu, openDataScope, openEdit]
  );

  return (
    <>
      <ProTable<RoleItem, RoleSearchParams>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        scroll={{ x: 1000 }}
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
              getAdminApiSystemRolePage({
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
        toolBarRender={() => [
          <AuthGuard key="create" perm="system:role:create">
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新增角色
            </Button>
          </AuthGuard>,
        ]}
      />

      <Modal
        open={dialogOpen}
        title={editingRole ? '编辑角色' : '新增角色'}
        width={480}
        footer={null}
        destroyOnHidden
        onCancel={closeDialog}
      >
        <RoleFormContent
          key={dialogKey}
          initialValues={modalInitialValues}
          codeDisabled={editingRole?.code === 'super_admin'}
          submitting={submitting}
          onCancel={closeDialog}
          onSubmit={handleSubmit}
        />
      </Modal>

      <Modal
        open={menuDialogOpen}
        title="分配菜单权限"
        width={520}
        okText="保存权限"
        cancelText="取消"
        confirmLoading={submitting}
        destroyOnHidden
        onCancel={() => setMenuDialogOpen(false)}
        onOk={() => void saveAssignMenu()}
      >
        <div className="mb-3 mt-2 flex items-center justify-between">
          <span className="text-sm text-slate-500">角色：{activeRoleName}</span>
          <Checkbox
            checked={menuCheckStrictly}
            onChange={(e) => {
              const next = e.target.checked;
              if (next) {
                setMenuCheckedKeys((prev) => [...new Set([...prev, ...menuHalfCheckedKeys])]);
                setMenuHalfCheckedKeys([]);
              } else {
                const { checked, halfChecked } = splitCheckedForLinkedMode(
                  menuTreeData,
                  menuCheckedKeys
                );
                setMenuCheckedKeys(checked);
                setMenuHalfCheckedKeys(halfChecked);
              }
              setMenuCheckStrictly(next);
            }}
          >
            父子独立勾选
          </Checkbox>
        </div>
        <div className="border border-solid border-slate-200 dark:border-slate-700 rounded p-3 max-h-80 overflow-y-auto">
          <Tree
            checkable
            blockNode
            defaultExpandAll
            checkStrictly={menuCheckStrictly}
            treeData={menuTreeData}
            checkedKeys={
              menuCheckStrictly
                ? { checked: menuCheckedKeys, halfChecked: [] }
                : menuCheckedKeys
            }
            onCheck={handleMenuCheck}
          />
        </div>
      </Modal>

      <Modal
        open={scopeDialogOpen}
        title="配置数据权限"
        width={500}
        okText="保存范围"
        cancelText="取消"
        confirmLoading={submitting}
        destroyOnHidden
        onCancel={() => setScopeDialogOpen(false)}
        onOk={() => void saveDataScope()}
      >
        <Form labelCol={{ span: 6 }} wrapperCol={{ span: 18 }} className="mt-4">
          <Form.Item label="角色名称">
            <Input value={activeRoleName} disabled />
          </Form.Item>
          <Form.Item label="权限范围">
            <DictSelect
              type="sys_data_scope"
              allowClear={false}
              value={dataScope}
              onChange={(val) => {
                const next = typeof val === 'number' ? val : 1;
                setDataScope(next);
                if (next === 2) {
                  void ensureDeptTree().catch(() => {});
                }
              }}
            />
          </Form.Item>
          {dataScope === 2 ? (
            <Form.Item label="自定义部门">
              <div className="w-full border border-solid border-slate-200 dark:border-slate-700 rounded p-2 max-h-60 overflow-y-auto">
                <Tree
                  checkable
                  blockNode
                  defaultExpandAll
                  checkStrictly
                  treeData={deptTreeData}
                  checkedKeys={{ checked: scopeDeptIds, halfChecked: [] }}
                  onCheck={(checked) => {
                    const nextKeys = Array.isArray(checked) ? checked : checked.checked;
                    setScopeDeptIds(nextKeys.map(Number));
                  }}
                />
              </div>
            </Form.Item>
          ) : null}
        </Form>
      </Modal>
    </>
  );
}
