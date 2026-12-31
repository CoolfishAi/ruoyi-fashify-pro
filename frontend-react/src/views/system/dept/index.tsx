import { useCallback, useEffect, useMemo, useState, type Key } from 'react';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Radio,
  Space,
  Table,
  Tooltip,
  TreeSelect,
  type TableColumnsType,
} from 'antd';
import {
  deleteAdminApiSystemDeptDelete,
  getAdminApiSystemDeptList,
  postAdminApiSystemDeptCreate,
  putAdminApiSystemDeptUpdate,
  unwrapApi,
} from '@/api';
import { AuthGuard } from '@/components/AuthGuard';
import { DictTag } from '@/components/DictTag';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';

interface DeptRow {
  id: number;
  parentId: number;
  name: string;
  sort: number;
  leader: string;
  phone: string;
  email: string;
  status: number;
  children?: DeptRow[];
}

interface DeptFormValues {
  parentId: number;
  name: string;
  sort: number;
  leader: string;
  phone: string;
  email: string;
  status: number;
}

interface DeptTreeSelectNode {
  title: string;
  value: number;
  key: number;
  disabled?: boolean;
  children?: DeptTreeSelectNode[];
}

const INITIAL_DEPT_FORM: DeptFormValues = {
  parentId: 0,
  name: '',
  sort: 0,
  leader: '',
  phone: '',
  email: '',
  status: 0,
};

function normalizeDeptTree(nodes: DeptRow[]): DeptRow[] {
  return nodes.map((node) => ({
    ...node,
    children: node.children?.length ? normalizeDeptTree(node.children) : undefined,
  }));
}

function collectExpandableIds(nodes: DeptRow[]): Key[] {
  const keys: Key[] = [];
  for (const node of nodes) {
    if (node.children?.length) {
      keys.push(node.id);
      keys.push(...collectExpandableIds(node.children));
    }
  }
  return keys;
}

function toDeptSelectTree(
  nodes: DeptRow[],
  editingId: number,
  ancestorDisabled = false
): DeptTreeSelectNode[] {
  return nodes.map((node) => {
    const disabled = ancestorDisabled || (editingId > 0 && node.id === editingId);
    return {
      title: node.name,
      value: node.id,
      key: node.id,
      disabled,
      children: node.children?.length
        ? toDeptSelectTree(node.children, editingId, disabled)
        : undefined,
    };
  });
}

interface DeptFormContentProps {
  initialValues: DeptFormValues;
  parentTreeOptions: DeptTreeSelectNode[];
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: DeptFormValues) => Promise<void>;
}

function DeptFormContent({
  initialValues,
  parentTreeOptions,
  submitting,
  onCancel,
  onSubmit,
}: DeptFormContentProps) {
  const [form] = Form.useForm<DeptFormValues>();

  return (
    <Form<DeptFormValues>
      form={form}
      labelCol={{ span: 5 }}
      wrapperCol={{ span: 19 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item label="上级部门" name="parentId">
        <TreeSelect
          treeData={parentTreeOptions}
          treeDefaultExpandAll
          style={{ width: '100%' }}
        />
      </Form.Item>
      <Form.Item
        label="部门名称"
        name="name"
        rules={[{ required: true, message: '请输入部门名称' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item label="负责人" name="leader">
        <Input />
      </Form.Item>
      <Form.Item label="联系电话" name="phone">
        <Input />
      </Form.Item>
      <Form.Item label="邮箱" name="email">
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
      <div className="flex justify-end gap-2 mt-6">
        <Button onClick={onCancel}>取消</Button>
        <Button type="primary" htmlType="submit" loading={submitting}>
          保存
        </Button>
      </div>
    </Form>
  );
}

export default function SystemDeptPage() {
  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canCreate = hasPermission('system:dept:create');
  const canUpdate = hasPermission('system:dept:update');
  const canDelete = hasPermission('system:dept:delete');

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [searchName, setSearchName] = useState('');
  const [treeData, setTreeData] = useState<DeptRow[]>([]);
  const [expandedRowKeys, setExpandedRowKeys] = useState<Key[]>([]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [dialogTitle, setDialogTitle] = useState('新增部门');
  const [editingId, setEditingId] = useState(0);
  const [modalInitialValues, setModalInitialValues] = useState<DeptFormValues>(INITIAL_DEPT_FORM);

  const fetchList = useCallback(async (nameFilter?: string) => {
    setLoading(true);
    try {
      const data = await unwrapApi(
        getAdminApiSystemDeptList({ name: nameFilter || undefined })
      );
      const normalized = normalizeDeptTree(data as DeptRow[]);
      setTreeData(normalized);
      setExpandedRowKeys(collectExpandableIds(normalized));
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchList('');
  }, [fetchList]);

  const expandableIds = useMemo(() => collectExpandableIds(treeData), [treeData]);
  const isAllExpanded = expandableIds.length > 0 && expandedRowKeys.length > 0;

  const parentTreeOptions = useMemo<DeptTreeSelectNode[]>(
    () => [
      {
        title: '顶级部门',
        value: 0,
        key: 0,
        children: toDeptSelectTree(treeData, editingId),
      },
    ],
    [treeData, editingId]
  );

  const handleResetSearch = () => {
    setSearchName('');
    void fetchList('');
  };

  const toggleExpandAll = () => {
    setExpandedRowKeys(isAllExpanded ? [] : expandableIds);
  };

  const openCreate = useCallback(
    (parentId?: number) => {
      setEditingId(0);
      setDialogTitle('新增部门');
      setModalInitialValues({
        ...INITIAL_DEPT_FORM,
        parentId: parentId ?? treeData[0]?.id ?? 0,
      });
      setDialogKey((k) => k + 1);
      setDialogOpen(true);
    },
    [treeData]
  );

  const openEdit = useCallback((row: DeptRow) => {
    setEditingId(row.id);
    setDialogTitle('编辑部门');
    setModalInitialValues({
      parentId: row.parentId ?? 0,
      name: row.name ?? '',
      sort: row.sort ?? 0,
      leader: row.leader ?? '',
      phone: row.phone ?? '',
      email: row.email ?? '',
      status: row.status ?? 0,
    });
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }, []);

  const closeDialog = () => {
    setDialogOpen(false);
  };

  const handleSubmit = async (values: DeptFormValues) => {
    const payload: DeptFormValues = {
      parentId: values.parentId ?? 0,
      name: values.name,
      sort: values.sort ?? 0,
      leader: values.leader ?? '',
      phone: values.phone ?? '',
      email: values.email ?? '',
      status: values.status ?? 0,
    };
    setSubmitting(true);
    try {
      if (editingId) {
        await unwrapApi(putAdminApiSystemDeptUpdate({ id: editingId, ...payload }));
        getFeedback().message.success('部门已更新');
      } else {
        await unwrapApi(postAdminApiSystemDeptCreate(payload));
        getFeedback().message.success('部门已创建');
      }
      closeDialog();
      await fetchList(searchName);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = useCallback(
    async (id: number) => {
      try {
        await unwrapApi(deleteAdminApiSystemDeptDelete({ id }));
        getFeedback().message.success('删除成功');
        await fetchList(searchName);
      } catch {
        // Request interceptor surfaces error notification.
      }
    },
    [fetchList, searchName]
  );

  const columns = useMemo<TableColumnsType<DeptRow>>(
    () => [
      {
        title: '部门名称',
        dataIndex: 'name',
        width: 220,
      },
      {
        title: '负责人',
        dataIndex: 'leader',
        width: 120,
      },
      {
        title: '联系电话',
        dataIndex: 'phone',
        width: 140,
      },
      {
        title: '邮箱',
        dataIndex: 'email',
        width: 190,
        ellipsis: true,
      },
      {
        title: '排序',
        dataIndex: 'sort',
        width: 80,
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 90,
        render: (status: number) => <DictTag type="sys_common_status" value={status} />,
      },
      {
        title: '操作',
        key: 'action',
        width: 205,
        fixed: 'right',
        render: (_, row) => (
          <Space size={0}>
            {canCreate ? (
              <Button type="link" size="small" onClick={() => openCreate(row.id)}>
                新增下级
              </Button>
            ) : null}
            {canUpdate ? (
              <Button type="link" size="small" onClick={() => openEdit(row)}>
                编辑
              </Button>
            ) : null}
            {canDelete ? (
              <Popconfirm
                title="确认删除该部门？"
                disabled={row.parentId === 0}
                onConfirm={() => void handleDelete(row.id)}
              >
                <Button type="link" size="small" danger disabled={row.parentId === 0}>
                  删除
                </Button>
              </Popconfirm>
            ) : null}
          </Space>
        ),
      },
    ],
    [canCreate, canDelete, canUpdate, handleDelete, openCreate, openEdit]
  );

  return (
    <Card variant="borderless" className="shadow-sm">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Input
          value={searchName}
          onChange={(e) => setSearchName(e.target.value)}
          placeholder="部门名称"
          allowClear
          style={{ width: 200 }}
          onPressEnter={() => void fetchList(searchName)}
        />
        <Button type="primary" onClick={() => void fetchList(searchName)}>
          查询
        </Button>
        <Button onClick={handleResetSearch}>重置</Button>
      </div>

      <div className="flex items-center justify-between mb-4">
        <Space>
          <AuthGuard perm="system:dept:create">
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openCreate()}>
              新增部门
            </Button>
          </AuthGuard>
          <Button onClick={toggleExpandAll}>
            {isAllExpanded ? '全部折叠' : '全部展开'}
          </Button>
        </Space>
        <Tooltip title="刷新">
          <Button icon={<ReloadOutlined />} onClick={() => void fetchList(searchName)} />
        </Tooltip>
      </div>

      <Table<DeptRow>
        rowKey="id"
        loading={loading}
        dataSource={treeData}
        columns={columns}
        pagination={false}
        bordered
        scroll={{ x: 960 }}
        expandable={{
          expandedRowKeys,
          onExpandedRowsChange: (keys) => setExpandedRowKeys([...keys]),
        }}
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
        <DeptFormContent
          key={dialogKey}
          initialValues={modalInitialValues}
          parentTreeOptions={parentTreeOptions}
          submitting={submitting}
          onCancel={closeDialog}
          onSubmit={handleSubmit}
        />
      </Modal>
    </Card>
  );
}
