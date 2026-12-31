import { useCallback, useEffect, useMemo, useRef, useState, type Key } from 'react';
import {
  DownloadOutlined,
  InboxOutlined,
  PlusOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import {
  ProTable,
  type ActionType,
  type ProColumns,
  type ProFormInstance,
} from '@ant-design/pro-components';
import {
  Button,
  Card,
  Col,
  Form,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Row,
  Select,
  Switch,
  Tree,
  TreeSelect,
  Upload,
  type TreeDataNode,
  type UploadProps,
} from 'antd';
import {
  deleteAdminApiSystemUserDelete,
  getAdminApiSystemDeptSimpleList,
  getAdminApiSystemPostSimpleList,
  getAdminApiSystemRoleSimpleList,
  getAdminApiSystemUserGet,
  getAdminApiSystemUserPage,
  postAdminApiSystemUserCreate,
  putAdminApiSystemUserUpdate,
  putAdminApiSystemUserUpdatePassword,
  putAdminApiSystemUserUpdateStatus,
  unwrapApi,
} from '@/api';
import { AuthGuard } from '@/components/AuthGuard';
import { DictSelect } from '@/components/DictSelect';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';
import { formatDateTime } from '@/utils/format';
import { downloadBlob, uploadMultipart } from '@/utils/request';

interface UserItem {
  id: number;
  username: string;
  nickname: string;
  deptId: number;
  deptName: string;
  mobile: string;
  email: string;
  status: number;
  remark: string;
  createTime: string;
}

interface DeptNode {
  id: number;
  name: string;
  children?: DeptNode[];
}

interface SimpleOption {
  id: number;
  name: string;
}

type UserSearchParams = {
  username?: string;
  mobile?: string;
  status?: number;
  deptId?: number;
};

interface UserFormValues {
  username: string;
  password?: string;
  nickname: string;
  deptId: number | undefined;
  mobile: string;
  email: string;
  status: number;
  remark: string;
  roleIds: number[];
  postIds: number[];
}

interface DeptTreeSelectNode {
  title: string;
  value: number;
  key: number;
  children?: DeptTreeSelectNode[];
}

const INITIAL_FORM_VALUES: UserFormValues = {
  username: '',
  password: '',
  nickname: '',
  deptId: undefined,
  mobile: '',
  email: '',
  status: 0,
  remark: '',
  roleIds: [],
  postIds: [],
};

function collectDeptKeys(nodes: DeptNode[]): Key[] {
  const keys: Key[] = [];
  for (const node of nodes) {
    keys.push(node.id);
    if (node.children?.length) {
      keys.push(...collectDeptKeys(node.children));
    }
  }
  return keys;
}

function filterDeptTree(nodes: DeptNode[], keyword: string): DeptNode[] {
  if (!keyword) return nodes;
  const kw = keyword.toLowerCase();
  const result: DeptNode[] = [];
  for (const node of nodes) {
    const filteredChildren = node.children?.length
      ? filterDeptTree(node.children, kw)
      : undefined;
    if (node.name.toLowerCase().includes(kw) || (filteredChildren && filteredChildren.length > 0)) {
      result.push({
        ...node,
        children: filteredChildren?.length ? filteredChildren : undefined,
      });
    }
  }
  return result;
}

function toTreeData(nodes: DeptNode[]): TreeDataNode[] {
  return nodes.map((node) => ({
    key: node.id,
    title: node.name,
    children: node.children?.length ? toTreeData(node.children) : undefined,
  }));
}

function toDeptSelectData(nodes: DeptNode[]): DeptTreeSelectNode[] {
  return nodes.map((node) => ({
    title: node.name,
    value: node.id,
    key: node.id,
    children: node.children?.length ? toDeptSelectData(node.children) : undefined,
  }));
}

interface UserFormContentProps {
  initialValues: UserFormValues;
  isEdit: boolean;
  submitting: boolean;
  deptSelectData: DeptTreeSelectNode[];
  roleOptions: SimpleOption[];
  postOptions: SimpleOption[];
  onCancel: () => void;
  onSubmit: (values: UserFormValues) => Promise<void>;
}

function UserFormContent({
  initialValues,
  isEdit,
  submitting,
  deptSelectData,
  roleOptions,
  postOptions,
  onCancel,
  onSubmit,
}: UserFormContentProps) {
  const [userForm] = Form.useForm<UserFormValues>();

  return (
    <Form<UserFormValues>
      form={userForm}
      labelCol={{ flex: '76px' }}
      wrapperCol={{ flex: '1' }}
      initialValues={initialValues}
      onFinish={(values) => void onSubmit(values)}
      className="mt-4"
    >
      <Row gutter={16}>
        <Col xs={24} sm={12}>
          <Form.Item
            label="用户名"
            name="username"
            labelCol={{ flex: '76px' }}
            wrapperCol={{ flex: '1' }}
            rules={[
              { required: true, message: '请输入用户名' },
              { min: 2, message: '用户名至少 2 个字符' },
            ]}
          >
            <Input disabled={isEdit} />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item
            label="昵称"
            name="nickname"
            labelCol={{ flex: '76px' }}
            wrapperCol={{ flex: '1' }}
            rules={[{ required: true, message: '请输入昵称' }]}
          >
            <Input />
          </Form.Item>
        </Col>
        {!isEdit ? (
          <Col xs={24} sm={12}>
            <Form.Item
              label="初始密码"
              name="password"
              labelCol={{ flex: '76px' }}
              wrapperCol={{ flex: '1' }}
              rules={[
                { required: true, message: '请输入初始密码' },
                { min: 6, message: '初始密码至少 6 位' },
              ]}
            >
              <Input.Password autoComplete="new-password" />
            </Form.Item>
          </Col>
        ) : null}
        <Col xs={24} sm={12}>
          <Form.Item
            label="归属部门"
            name="deptId"
            labelCol={{ flex: '76px' }}
            wrapperCol={{ flex: '1' }}
            rules={[{ required: true, message: '请选择部门' }]}
          >
            <TreeSelect
              treeData={deptSelectData}
              treeDefaultExpandAll
              placeholder="请选择部门"
              style={{ width: '100%' }}
            />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item
            label="手机号"
            name="mobile"
            labelCol={{ flex: '76px' }}
            wrapperCol={{ flex: '1' }}
          >
            <Input />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item
            label="邮箱"
            name="email"
            labelCol={{ flex: '76px' }}
            wrapperCol={{ flex: '1' }}
          >
            <Input />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item label="角色" name="roleIds">
        <Select
          mode="multiple"
          placeholder="请选择角色"
          options={roleOptions.map((r) => ({ label: r.name, value: r.id }))}
        />
      </Form.Item>

      <Form.Item label="岗位" name="postIds">
        <Select
          mode="multiple"
          placeholder="请选择岗位"
          options={postOptions.map((p) => ({ label: p.name, value: p.id }))}
        />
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

interface ResetPwdFormContentProps {
  username: string;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: { password: string }) => Promise<void>;
}

function ResetPwdFormContent({
  username,
  submitting,
  onCancel,
  onSubmit,
}: ResetPwdFormContentProps) {
  const [pwdForm] = Form.useForm<{ password: string }>();

  return (
    <>
      <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 mb-4">
        为用户 &quot;{username}&quot; 设置新密码（至少6位）
      </p>
      <Form<{ password: string }>
        form={pwdForm}
        onFinish={(values) => void onSubmit(values)}
      >
        <Form.Item
          label="新密码"
          name="password"
          rules={[
            { required: true, message: '请输入新密码' },
            { min: 6, message: '密码长度至少 6 位' },
          ]}
        >
          <Input.Password placeholder="请输入至少 6 位新密码" autoComplete="new-password" />
        </Form.Item>
        <div className="flex justify-end gap-2 mt-6">
          <Button onClick={onCancel}>取消</Button>
          <Button type="primary" htmlType="submit" loading={submitting}>
            保存
          </Button>
        </div>
      </Form>
    </>
  );
}

export default function SystemUserPage() {
  const actionRef = useRef<ActionType | undefined>(undefined);
  const searchFormRef = useRef<ProFormInstance | undefined>(undefined);

  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canUpdate = hasPermission('system:user:update');

  const [deptKeyword, setDeptKeyword] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState<number | undefined>(undefined);
  const [deptTree, setDeptTree] = useState<DeptNode[]>([]);
  const [manualExpandedKeys, setManualExpandedKeys] = useState<Key[] | null>(null);
  const [roleOptions, setRoleOptions] = useState<SimpleOption[]>([]);
  const [postOptions, setPostOptions] = useState<SimpleOption[]>([]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [editingId, setEditingId] = useState<number>(0);
  const [modalInitialValues, setModalInitialValues] = useState<UserFormValues>(INITIAL_FORM_VALUES);
  const [submitting, setSubmitting] = useState(false);

  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdKey, setPwdKey] = useState(0);
  const [pwdUser, setPwdUser] = useState<UserItem | null>(null);
  const [pwdSubmitting, setPwdSubmitting] = useState(false);

  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      unwrapApi(getAdminApiSystemDeptSimpleList()).catch(() => [] as DeptNode[]),
      unwrapApi(getAdminApiSystemRoleSimpleList()).catch(() => [] as SimpleOption[]),
      unwrapApi(getAdminApiSystemPostSimpleList()).catch(() => [] as SimpleOption[]),
    ]).then(([depts, roles, posts]) => {
      if (!active) return;
      setDeptTree(depts as DeptNode[]);
      setRoleOptions(roles);
      setPostOptions(posts);
    });
    return () => {
      active = false;
    };
  }, []);

  const filteredDeptNodes = useMemo(
    () => filterDeptTree(deptTree, deptKeyword.trim()),
    [deptTree, deptKeyword]
  );

  const deptTreeData = useMemo(() => toTreeData(filteredDeptNodes), [filteredDeptNodes]);
  const deptSelectData = useMemo(() => toDeptSelectData(deptTree), [deptTree]);
  const allDeptKeys = useMemo(() => collectDeptKeys(deptTree), [deptTree]);
  const expandedDeptKeys = deptKeyword.trim()
    ? collectDeptKeys(filteredDeptNodes)
    : (manualExpandedKeys ?? allDeptKeys);

  const tableParams = useMemo(() => ({ deptId: selectedDeptId }), [selectedDeptId]);

  const clearDeptFilter = () => {
    setSelectedDeptId(undefined);
  };

  const openCreate = () => {
    setEditingId(0);
    setModalInitialValues({
      ...INITIAL_FORM_VALUES,
      deptId: selectedDeptId ?? deptTree[0]?.id,
    });
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  };

  const openEdit = useCallback(async (id: number) => {
    try {
      const detail = await unwrapApi(getAdminApiSystemUserGet({ id }));
      setEditingId(detail.id);
      setModalInitialValues({
        username: detail.username,
        password: '',
        nickname: detail.nickname,
        deptId: detail.deptId,
        mobile: detail.mobile,
        email: detail.email,
        status: detail.status,
        remark: detail.remark,
        roleIds: detail.roleIds,
        postIds: detail.postIds,
      });
      setDialogKey((k) => k + 1);
      setDialogOpen(true);
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const closeDialog = () => {
    setDialogOpen(false);
    setEditingId(0);
  };

  const handleSubmit = async (values: UserFormValues) => {
    const deptId = values.deptId;
    if (!deptId) return;

    setSubmitting(true);
    try {
      if (editingId) {
        await unwrapApi(
          putAdminApiSystemUserUpdate({
            id: editingId,
            nickname: values.nickname,
            deptId,
            mobile: values.mobile,
            email: values.email,
            status: values.status,
            remark: modalInitialValues.remark,
            roleIds: values.roleIds,
            postIds: values.postIds,
          })
        );
        getFeedback().message.success('用户已更新');
      } else {
        await unwrapApi(
          postAdminApiSystemUserCreate({
            username: values.username,
            password: values.password ?? '',
            nickname: values.nickname,
            deptId,
            mobile: values.mobile,
            email: values.email,
            status: values.status,
            remark: '',
            roleIds: values.roleIds,
            postIds: values.postIds,
          })
        );
        getFeedback().message.success('用户已创建');
      }
      closeDialog();
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = useCallback(async (row: UserItem, enabled: boolean) => {
    const nextStatus = enabled ? 0 : 1;
    try {
      await unwrapApi(putAdminApiSystemUserUpdateStatus({ id: row.id, status: nextStatus }));
      getFeedback().message.success(enabled ? '已启用用户' : '已停用用户');
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const openResetPwd = useCallback((row: UserItem) => {
    setPwdUser(row);
    setPwdKey((k) => k + 1);
    setPwdOpen(true);
  }, []);

  const handleSubmitResetPwd = async (values: { password: string }) => {
    if (!pwdUser) return;
    setPwdSubmitting(true);
    try {
      await unwrapApi(putAdminApiSystemUserUpdatePassword({ id: pwdUser.id, password: values.password }));
      getFeedback().message.success('密码已重置');
      setPwdOpen(false);
      setPwdUser(null);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setPwdSubmitting(false);
    }
  };

  const handleDelete = useCallback(async (id: number) => {
    try {
      await unwrapApi(deleteAdminApiSystemUserDelete({ id }));
      getFeedback().message.success('删除成功');
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const handleExport = async () => {
    const values = searchFormRef.current?.getFieldsValue() as UserSearchParams | undefined;
    try {
      await downloadBlob(
        '/system/user/export',
        {
          username: values?.username || undefined,
          status: values?.status,
          deptId: selectedDeptId,
        },
        'users.xlsx'
      );
    } catch {
      // Request helper surfaces error notification.
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      await downloadBlob('/system/user/import-template', undefined, 'user-import-template.xlsx');
    } catch {
      // Request helper surfaces error notification.
    }
  };

  const handleImportFile: UploadProps['customRequest'] = async (options) => {
    const rawFile = options.file;
    if (!(rawFile instanceof File)) {
      options.onError?.(new Error('无效的文件对象'));
      return;
    }
    try {
      const res = await uploadMultipart<{ created: number; skipped: number; errors: string[] }>(
        '/system/user/import',
        rawFile
      );
      const { message } = getFeedback();
      if (res.created === 0 && res.errors.length > 0) {
        message.warning(`导入失败（跳过 ${res.skipped} 条）：${res.errors[0]}`);
      } else if (res.skipped > 0 && res.errors.length > 0) {
        message.warning(`导入完成：新增 ${res.created} 条，跳过 ${res.skipped} 条（${res.errors[0]}）`);
      } else {
        message.success(`导入完成：新增 ${res.created} 条，跳过 ${res.skipped} 条`);
      }
      setImportOpen(false);
      await actionRef.current?.reload();
      options.onSuccess?.(res);
    } catch (error) {
      options.onError?.(error instanceof Error ? error : new Error('导入失败'));
    }
  };

  const columns = useMemo<ProColumns<UserItem>[]>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 70,
        hideInSearch: true,
      },
      {
        title: '用户名',
        dataIndex: 'username',
        width: 120,
        fieldProps: {
          placeholder: '用户名',
          allowClear: true,
        },
      },
      {
        title: '昵称',
        dataIndex: 'nickname',
        width: 120,
        hideInSearch: true,
      },
      {
        title: '部门',
        dataIndex: 'deptName',
        width: 120,
        hideInSearch: true,
      },
      {
        title: '手机号',
        dataIndex: 'mobile',
        width: 130,
        fieldProps: {
          placeholder: '手机号',
          allowClear: true,
        },
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 90,
        renderFormItem: () => <DictSelect type="sys_common_status" placeholder="状态" />,
        render: (_, row) => (
          <Switch
            checked={row.status === 0}
            disabled={row.id === 1 || !canUpdate}
            onChange={(checked) => void handleToggleStatus(row, checked)}
          />
        ),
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
        width: 190,
        fixed: 'right',
        render: (_, row) => [
          <AuthGuard key="edit" perm="system:user:update">
            <Button type="link" size="small" onClick={() => void openEdit(row.id)}>
              编辑
            </Button>
          </AuthGuard>,
          <AuthGuard key="pwd" perm="system:user:update">
            <Button type="link" size="small" onClick={() => openResetPwd(row)}>
              改密
            </Button>
          </AuthGuard>,
          <AuthGuard key="delete" perm="system:user:delete">
            <Popconfirm
              title="确认删除该用户？"
              disabled={row.id === 1}
              onConfirm={() => void handleDelete(row.id)}
            >
              <Button type="link" size="small" danger disabled={row.id === 1}>
                删除
              </Button>
            </Popconfirm>
          </AuthGuard>,
        ],
      },
    ],
    [canUpdate, handleDelete, handleToggleStatus, openEdit, openResetPwd]
  );

  return (
    <>
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={6}>
          <Card
            variant="borderless"
            className="shadow-sm h-full"
            title="组织部门"
            extra={
              selectedDeptId !== undefined ? (
                <Button type="link" size="small" onClick={clearDeptFilter} style={{ paddingInline: 0 }}>
                  全部
                </Button>
              ) : null
            }
          >
            <Input
              value={deptKeyword}
              onChange={(e) => setDeptKeyword(e.target.value)}
              placeholder="筛选部门"
              allowClear
              size="small"
              className="mb-3"
            />
            <Tree
              blockNode
              treeData={deptTreeData}
              expandedKeys={expandedDeptKeys}
              onExpand={(keys) => {
                if (!deptKeyword.trim()) {
                  setManualExpandedKeys(keys);
                }
              }}
              selectedKeys={selectedDeptId !== undefined ? [selectedDeptId] : []}
              onSelect={(keys) => {
                setSelectedDeptId(keys.length > 0 ? Number(keys[0]) : undefined);
              }}
            />
          </Card>
        </Col>

        <Col xs={24} lg={18}>
          <ProTable<UserItem, UserSearchParams>
            rowKey="id"
            actionRef={actionRef}
            formRef={searchFormRef}
            params={tableParams}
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
            onReset={() => setSelectedDeptId(undefined)}
            request={async (params) => {
              try {
                const res = await unwrapApi(
                  getAdminApiSystemUserPage({
                    pageNo: params.current ?? 1,
                    pageSize: params.pageSize ?? 10,
                    username: params.username || undefined,
                    mobile: params.mobile || undefined,
                    status: params.status,
                    deptId: params.deptId,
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
              <AuthGuard key="create" perm="system:user:create">
                <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
                  新增用户
                </Button>
              </AuthGuard>,
              <AuthGuard key="export" perm="system:user:export">
                <Button icon={<DownloadOutlined />} onClick={() => void handleExport()}>
                  导出 Excel
                </Button>
              </AuthGuard>,
              <AuthGuard key="import" perm="system:user:import">
                <Button icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>
                  导入 Excel
                </Button>
              </AuthGuard>,
            ]}
          />
        </Col>
      </Row>

      <Modal
        open={dialogOpen}
        title={editingId ? '编辑用户' : '新增用户'}
        width={560}
        footer={null}
        destroyOnHidden
        onCancel={closeDialog}
      >
        <UserFormContent
          key={dialogKey}
          initialValues={modalInitialValues}
          isEdit={Boolean(editingId)}
          submitting={submitting}
          deptSelectData={deptSelectData}
          roleOptions={roleOptions}
          postOptions={postOptions}
          onCancel={closeDialog}
          onSubmit={handleSubmit}
        />
      </Modal>

      <Modal
        open={pwdOpen}
        title="重置密码"
        width={420}
        footer={null}
        destroyOnHidden
        onCancel={() => {
          setPwdOpen(false);
          setPwdUser(null);
        }}
      >
        <ResetPwdFormContent
          key={pwdKey}
          username={pwdUser?.username ?? ''}
          submitting={pwdSubmitting}
          onCancel={() => {
            setPwdOpen(false);
            setPwdUser(null);
          }}
          onSubmit={handleSubmitResetPwd}
        />
      </Modal>

      <Modal
        open={importOpen}
        title="批量导入用户"
        width={460}
        footer={null}
        destroyOnHidden
        onCancel={() => setImportOpen(false)}
      >
        <div className="space-y-4 mt-2">
          <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-300">
            <span>请按标准模板填写后上传 .xlsx 文件</span>
            <Button
              type="link"
              size="small"
              onClick={() => void handleDownloadTemplate()}
              style={{ paddingInline: 0 }}
            >
              下载模板
            </Button>
          </div>
          <Upload.Dragger accept=".xlsx" showUploadList={false} customRequest={handleImportFile}>
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p className="ant-upload-text">拖拽文件到此处，或点击上传</p>
          </Upload.Dragger>
        </div>
      </Modal>
    </>
  );
}
