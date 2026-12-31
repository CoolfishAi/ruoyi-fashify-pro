import { useCallback, useEffect, useMemo, useState, type Key } from 'react';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Radio,
  Row,
  Space,
  Switch,
  Table,
  Tooltip,
  TreeSelect,
  type TableColumnsType,
} from 'antd';
import {
  deleteAdminApiSystemMenuDelete,
  getAdminApiSystemMenuList,
  postAdminApiSystemMenuCreate,
  putAdminApiSystemMenuUpdate,
  unwrapApi,
} from '@/api';
import { AuthGuard } from '@/components/AuthGuard';
import { DictTag } from '@/components/DictTag';
import { IconPicker } from '@/components/IconPicker';
import { MenuIcon } from '@/components/MenuIcon';
import { getFeedback } from '@/utils/feedback';

interface MenuRow {
  id: number;
  parentId: number;
  name: string;
  permission: string;
  type: number;
  sort: number;
  path: string;
  component: string;
  icon: string;
  visible: boolean;
  keepAlive: boolean;
  status: number;
  children?: MenuRow[];
}

interface MenuFormValues {
  parentId: number;
  name: string;
  permission: string;
  type: number;
  sort: number;
  path: string;
  component: string;
  icon: string;
  visible: boolean;
  keepAlive: boolean;
  status: number;
}

interface MenuTreeSelectNode {
  title: string;
  value: number;
  key: number;
  disabled?: boolean;
  children?: MenuTreeSelectNode[];
}

const INITIAL_MENU_FORM: MenuFormValues = {
  parentId: 0,
  name: '',
  permission: '',
  type: 2,
  sort: 0,
  path: '',
  component: '',
  icon: '',
  visible: true,
  keepAlive: true,
  status: 0,
};

function normalizeMenuTree(nodes: MenuRow[]): MenuRow[] {
  return nodes.map((node) => {
    const normalizedChildren = node.children?.length ? normalizeMenuTree(node.children) : undefined;
    return {
      ...node,
      children: normalizedChildren,
    };
  });
}

function collectExpandableIds(nodes: MenuRow[]): Key[] {
  const keys: Key[] = [];
  for (const node of nodes) {
    if (node.children?.length) {
      keys.push(node.id);
      keys.push(...collectExpandableIds(node.children));
    }
  }
  return keys;
}

function toMenuSelectTree(
  nodes: MenuRow[],
  editingId: number,
  ancestorDisabled = false
): MenuTreeSelectNode[] {
  return nodes.map((node) => {
    const disabled = ancestorDisabled || (editingId > 0 && node.id === editingId);
    return {
      title: node.name,
      value: node.id,
      key: node.id,
      disabled,
      children: node.children?.length
        ? toMenuSelectTree(node.children, editingId, disabled)
        : undefined,
    };
  });
}

interface MenuFormContentProps {
  initialValues: MenuFormValues;
  parentTreeOptions: MenuTreeSelectNode[];
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: MenuFormValues) => Promise<void>;
}

function MenuFormContent({
  initialValues,
  parentTreeOptions,
  submitting,
  onCancel,
  onSubmit,
}: MenuFormContentProps) {
  const [form] = Form.useForm<MenuFormValues>();
  const watchedType = Form.useWatch('type', form);
  const currentType = watchedType ?? initialValues.type;

  return (
    <Form<MenuFormValues>
      form={form}
      labelCol={{ span: 5 }}
      wrapperCol={{ span: 19 }}
      initialValues={initialValues}
      preserve={false}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Form.Item label="上级菜单" name="parentId">
        <TreeSelect
          treeData={parentTreeOptions}
          treeDefaultExpandAll
          style={{ width: '100%' }}
        />
      </Form.Item>
      <Form.Item label="菜单类型" name="type">
        <Radio.Group
          options={[
            { label: '目录', value: 1 },
            { label: '菜单', value: 2 },
            { label: '按钮', value: 3 },
          ]}
        />
      </Form.Item>
      <Form.Item
        label="名称"
        name="name"
        rules={[{ required: true, message: '请输入菜单名称' }]}
      >
        <Input />
      </Form.Item>
      {currentType !== 3 ? (
        <Form.Item label="图标" name="icon">
          <IconPicker />
        </Form.Item>
      ) : null}
      {currentType !== 3 ? (
        <Form.Item
          label="路由地址"
          name="path"
          rules={[
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (getFieldValue('type') !== 3 && !String(value || '').trim()) {
                  return Promise.reject(new Error('目录或菜单必须填写路由地址'));
                }
                return Promise.resolve();
              },
            }),
          ]}
        >
          <Input placeholder="如 /system/user" />
        </Form.Item>
      ) : null}
      {currentType === 2 ? (
        <Form.Item label="组件路径" name="component">
          <Input placeholder="如 system/user/index" />
        </Form.Item>
      ) : null}
      {currentType !== 1 ? (
        <Form.Item label="权限标识" name="permission">
          <Input placeholder="如 system:user:create" />
        </Form.Item>
      ) : null}
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item
            label="排序"
            name="sort"
            labelCol={{ flex: '76px' }}
            wrapperCol={{ flex: '1' }}
          >
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item
            label="状态"
            name="status"
            labelCol={{ flex: '76px' }}
            wrapperCol={{ flex: '1' }}
          >
            <Radio.Group
              options={[
                { label: '正常', value: 0 },
                { label: '停用', value: 1 },
              ]}
            />
          </Form.Item>
        </Col>
        {currentType !== 3 ? (
          <Col span={12}>
            <Form.Item
              label="侧栏可见"
              name="visible"
              valuePropName="checked"
              labelCol={{ flex: '76px' }}
              wrapperCol={{ flex: '1' }}
            >
              <Switch />
            </Form.Item>
          </Col>
        ) : null}
        {currentType === 2 ? (
          <Col span={12}>
            <Form.Item
              label="页面缓存"
              name="keepAlive"
              valuePropName="checked"
              labelCol={{ flex: '76px' }}
              wrapperCol={{ flex: '1' }}
            >
              <Switch />
            </Form.Item>
          </Col>
        ) : null}
      </Row>
      <div className="flex justify-end gap-2 mt-6">
        <Button onClick={onCancel}>取消</Button>
        <Button type="primary" htmlType="submit" loading={submitting}>
          保存
        </Button>
      </div>
    </Form>
  );
}

export default function SystemMenuPage() {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [searchName, setSearchName] = useState('');
  const [treeData, setTreeData] = useState<MenuRow[]>([]);
  const [expandedRowKeys, setExpandedRowKeys] = useState<Key[]>([]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [editingId, setEditingId] = useState<number>(0);
  const [modalInitialValues, setModalInitialValues] = useState<MenuFormValues>(INITIAL_MENU_FORM);

  const fetchList = useCallback(async (nameFilter?: string) => {
    setLoading(true);
    try {
      const data = await unwrapApi(
        getAdminApiSystemMenuList({ name: nameFilter || undefined })
      );
      const normalized = normalizeMenuTree(data as MenuRow[]);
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

  const parentTreeOptions = useMemo<MenuTreeSelectNode[]>(
    () => [
      {
        title: '顶级目录',
        value: 0,
        key: 0,
        children: toMenuSelectTree(treeData, editingId),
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

  const openCreate = useCallback((parentId = 0) => {
    setEditingId(0);
    setModalInitialValues({
      ...INITIAL_MENU_FORM,
      parentId,
    });
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }, []);

  const openEdit = useCallback((row: MenuRow) => {
    setEditingId(row.id);
    setModalInitialValues({
      parentId: row.parentId,
      name: row.name,
      permission: row.permission,
      type: row.type,
      sort: row.sort,
      path: row.path,
      component: row.component,
      icon: row.icon,
      visible: row.visible,
      keepAlive: row.keepAlive,
      status: row.status,
    });
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }, []);

  const closeDialog = () => {
    setDialogOpen(false);
    setEditingId(0);
  };

  const handleSubmit = async (values: MenuFormValues) => {
    const base = {
      parentId: values.parentId ?? 0,
      name: values.name,
      type: values.type,
      sort: values.sort ?? 0,
      status: values.status ?? 0,
    };
    const payload: MenuFormValues =
      values.type === 1
        ? {
            ...base,
            icon: values.icon ?? '',
            path: values.path ?? '',
            component: '',
            permission: '',
            visible: values.visible ?? true,
            keepAlive: false,
          }
        : values.type === 3
          ? {
              ...base,
              icon: '',
              path: '',
              component: '',
              permission: values.permission ?? '',
              visible: true,
              keepAlive: false,
            }
          : {
              ...base,
              icon: values.icon ?? '',
              path: values.path ?? '',
              component: values.component ?? '',
              permission: values.permission ?? '',
              visible: values.visible ?? true,
              keepAlive: values.keepAlive ?? true,
            };
    setSubmitting(true);
    try {
      if (editingId) {
        await unwrapApi(
          putAdminApiSystemMenuUpdate({
            id: editingId,
            ...payload,
          })
        );
        getFeedback().message.success('菜单已更新');
      } else {
        await unwrapApi(postAdminApiSystemMenuCreate(payload));
        getFeedback().message.success('菜单已创建');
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
        await unwrapApi(deleteAdminApiSystemMenuDelete({ id }));
        getFeedback().message.success('删除成功');
        await fetchList(searchName);
      } catch {
        // Request interceptor surfaces error notification.
      }
    },
    [fetchList, searchName]
  );

  const columns = useMemo<TableColumnsType<MenuRow>>(
    () => [
      {
        title: '菜单名称',
        dataIndex: 'name',
        width: 220,
        render: (_, row) => (
          <span className="inline-flex items-center gap-1.5">
            {row.icon ? <MenuIcon name={row.icon} /> : null}
            <span>{row.name}</span>
          </span>
        ),
      },
      {
        title: '类型',
        dataIndex: 'type',
        width: 85,
        render: (type: number) => <DictTag type="sys_menu_type" value={type} />,
      },
      {
        title: '路由路径',
        dataIndex: 'path',
        width: 160,
        ellipsis: true,
      },
      {
        title: '组件路径',
        dataIndex: 'component',
        width: 180,
        ellipsis: true,
      },
      {
        title: '权限标识',
        dataIndex: 'permission',
        width: 180,
        ellipsis: true,
      },
      {
        title: '排序',
        dataIndex: 'sort',
        width: 70,
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 85,
        render: (status: number) => <DictTag type="sys_common_status" value={status} />,
      },
      {
        title: '操作',
        key: 'action',
        width: 210,
        fixed: 'right',
        render: (_, row) => (
          <Space size={0}>
            {row.type !== 3 ? (
              <AuthGuard perm="system:menu:create">
                <Button type="link" size="small" onClick={() => openCreate(row.id)}>
                  新增下级
                </Button>
              </AuthGuard>
            ) : null}
            <AuthGuard perm="system:menu:update">
              <Button type="link" size="small" onClick={() => openEdit(row)}>
                编辑
              </Button>
            </AuthGuard>
            <AuthGuard perm="system:menu:delete">
              <Popconfirm
                title="确认删除该菜单？"
                onConfirm={() => void handleDelete(row.id)}
              >
                <Button type="link" size="small" danger>
                  删除
                </Button>
              </Popconfirm>
            </AuthGuard>
          </Space>
        ),
      },
    ],
    [handleDelete, openCreate, openEdit]
  );

  return (
    <Card variant="borderless" className="shadow-sm">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Input
          value={searchName}
          onChange={(e) => setSearchName(e.target.value)}
          placeholder="菜单名称"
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
          <AuthGuard perm="system:menu:create">
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openCreate(0)}>
              新增菜单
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

      <Table<MenuRow>
        rowKey="id"
        loading={loading}
        dataSource={treeData}
        columns={columns}
        pagination={false}
        bordered
        scroll={{ x: 1080 }}
        expandable={{
          expandedRowKeys,
          onExpandedRowsChange: (keys) => setExpandedRowKeys([...keys]),
        }}
      />

      <Modal
        open={dialogOpen}
        title={editingId ? '编辑菜单' : '新增菜单'}
        width={560}
        footer={null}
        destroyOnHidden
        onCancel={closeDialog}
      >
        <MenuFormContent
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
