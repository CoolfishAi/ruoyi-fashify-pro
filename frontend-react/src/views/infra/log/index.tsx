import { useMemo, useRef, useState } from 'react';
import { ProTable, type ProColumns } from '@ant-design/pro-components';
import { Button, Card, Drawer, Tabs, Tag } from 'antd';
import { getAdminApiInfraLogLoginPage, getAdminApiInfraLogPage, unwrapApi } from '@/api';
import type { GetAdminApiInfraLogLoginPage200DataListItem } from '@/api/generated/model/getAdminApiInfraLogLoginPage200DataListItem';
import type { GetAdminApiInfraLogPage200DataListItem } from '@/api/generated/model/getAdminApiInfraLogPage200DataListItem';
import { usePermissionStore } from '@/store/permission';
import { formatDateTime } from '@/utils/format';
import { downloadBlob } from '@/utils/request';

type OperateLogRow = GetAdminApiInfraLogPage200DataListItem;
type LoginLogRow = GetAdminApiInfraLogLoginPage200DataListItem;

type OperateLogSearchParams = {
  module?: string;
  username?: string;
  method?: string;
};

type LoginLogSearchParams = {
  username?: string;
};

function formatJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function getMethodColor(method: string): string {
  if (method === 'DELETE') return 'error';
  if (method === 'POST') return 'success';
  return 'warning';
}

export default function InfraLogPage() {
  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canExport = hasPermission('infra:log:export');

  const [activeLog, setActiveLog] = useState<OperateLogRow | null>(null);
  const [exportingOp, setExportingOp] = useState(false);
  const [exportingLogin, setExportingLogin] = useState(false);

  const opQueryRef = useRef<OperateLogSearchParams>({});
  const loginQueryRef = useRef<LoginLogSearchParams>({});

  const handleExportOperate = async () => {
    setExportingOp(true);
    try {
      await downloadBlob(
        '/infra/log/export',
        {
          module: opQueryRef.current.module,
          username: opQueryRef.current.username,
          method: opQueryRef.current.method,
        },
        'operate-logs.xlsx'
      );
    } catch {
      // downloadBlob surfaces error toast.
    } finally {
      setExportingOp(false);
    }
  };

  const handleExportLogin = async () => {
    setExportingLogin(true);
    try {
      await downloadBlob(
        '/infra/log/login-export',
        {
          username: loginQueryRef.current.username,
        },
        'login-logs.xlsx'
      );
    } catch {
      // downloadBlob surfaces error toast.
    } finally {
      setExportingLogin(false);
    }
  };

  const operateColumns = useMemo<ProColumns<OperateLogRow>[]>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 75,
        hideInSearch: true,
      },
      {
        title: '操作人',
        dataIndex: 'username',
        width: 110,
        order: 2,
        fieldProps: {
          placeholder: '操作人',
          allowClear: true,
        },
      },
      {
        title: '模块',
        dataIndex: 'module',
        width: 140,
        order: 3,
        fieldProps: {
          placeholder: '模块名',
          allowClear: true,
        },
      },
      {
        title: '方法',
        dataIndex: 'method',
        width: 90,
        order: 1,
        valueType: 'select',
        fieldProps: {
          placeholder: '请求方法',
          allowClear: true,
          options: [
            { label: 'POST', value: 'POST' },
            { label: 'PUT', value: 'PUT' },
            { label: 'DELETE', value: 'DELETE' },
          ],
        },
        render: (_, row) => <Tag color={getMethodColor(row.method)}>{row.method}</Tag>,
      },
      {
        title: '请求地址',
        dataIndex: 'url',
        ellipsis: true,
        hideInSearch: true,
      },
      {
        title: 'IP',
        dataIndex: 'ip',
        width: 130,
        hideInSearch: true,
      },
      {
        title: '结果',
        dataIndex: 'resultCode',
        width: 85,
        hideInSearch: true,
        render: (_, row) => (
          <Tag color={row.resultCode === 0 ? 'success' : 'error'}>
            {row.resultCode === 0 ? '成功' : row.resultCode}
          </Tag>
        ),
      },
      {
        title: '耗时',
        dataIndex: 'duration',
        width: 85,
        hideInSearch: true,
        render: (_, row) => `${row.duration}ms`,
      },
      {
        title: '时间',
        dataIndex: 'createTime',
        width: 170,
        hideInSearch: true,
        render: (_, row) => formatDateTime(row.createTime),
      },
      {
        title: '详情',
        valueType: 'option',
        width: 75,
        fixed: 'right',
        render: (_, row) => [
          <Button key="view" type="link" size="small" onClick={() => setActiveLog(row)}>
            查看
          </Button>,
        ],
      },
    ],
    []
  );

  const loginColumns = useMemo<ProColumns<LoginLogRow>[]>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 75,
        hideInSearch: true,
      },
      {
        title: '用户名',
        dataIndex: 'username',
        width: 130,
        fieldProps: {
          placeholder: '用户名',
          allowClear: true,
        },
      },
      {
        title: '结果',
        dataIndex: 'result',
        width: 90,
        hideInSearch: true,
        render: (_, row) => (
          <Tag color={row.result === 0 ? 'success' : 'error'}>
            {row.result === 0 ? '成功' : '失败'}
          </Tag>
        ),
      },
      {
        title: '说明',
        dataIndex: 'message',
        width: 180,
        hideInSearch: true,
      },
      {
        title: 'IP',
        dataIndex: 'ip',
        width: 135,
        hideInSearch: true,
      },
      {
        title: 'User-Agent',
        dataIndex: 'userAgent',
        ellipsis: true,
        hideInSearch: true,
      },
      {
        title: '时间',
        dataIndex: 'createTime',
        width: 170,
        hideInSearch: true,
        render: (_, row) => formatDateTime(row.createTime),
      },
    ],
    []
  );

  return (
    <>
      <Card variant="borderless" className="shadow-sm">
        <Tabs
          defaultActiveKey="operate"
          items={[
            {
              key: 'operate',
              label: '操作日志',
              children: (
                <ProTable<OperateLogRow, OperateLogSearchParams>
                  rowKey="id"
                  ghost
                  columns={operateColumns}
                  scroll={{ x: 1080 }}
                  search={{
                    labelWidth: 'auto',
                    defaultCollapsed: false,
                    searchText: '查询',
                    resetText: '重置',
                  }}
                  options={{ setting: true, reload: true, density: true, fullScreen: false }}
                  pagination={{ defaultPageSize: 10, showSizeChanger: true }}
                  request={async (params) => {
                    const filters: OperateLogSearchParams = {
                      module: params.module || undefined,
                      username: params.username || undefined,
                      method: params.method || undefined,
                    };
                    opQueryRef.current = filters;
                    try {
                      const res = await unwrapApi(
                        getAdminApiInfraLogPage({
                          pageNo: params.current ?? 1,
                          pageSize: params.pageSize ?? 10,
                          ...filters,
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
                    canExport
                      ? [
                          <Button
                            key="export"
                            loading={exportingOp}
                            onClick={() => void handleExportOperate()}
                          >
                            导出 Excel
                          </Button>,
                        ]
                      : []
                  }
                />
              ),
            },
            {
              key: 'login',
              label: '登录日志',
              children: (
                <ProTable<LoginLogRow, LoginLogSearchParams>
                  rowKey="id"
                  ghost
                  columns={loginColumns}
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
                    const filters: LoginLogSearchParams = {
                      username: params.username || undefined,
                    };
                    loginQueryRef.current = filters;
                    try {
                      const res = await unwrapApi(
                        getAdminApiInfraLogLoginPage({
                          pageNo: params.current ?? 1,
                          pageSize: params.pageSize ?? 10,
                          ...filters,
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
                    canExport
                      ? [
                          <Button
                            key="export"
                            loading={exportingLogin}
                            onClick={() => void handleExportLogin()}
                          >
                            导出 Excel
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

      <Drawer
        open={Boolean(activeLog)}
        title="操作日志详情"
        size={520}
        destroyOnHidden
        onClose={() => setActiveLog(null)}
      >
        {activeLog && (
          <div className="space-y-3 text-sm">
            <div>
              <span className="text-slate-400">操作人：</span>
              {activeLog.username}
            </div>
            <div>
              <span className="text-slate-400">请求：</span>
              {activeLog.method} {activeLog.url}
            </div>
            <div>
              <span className="text-slate-400">IP / 耗时：</span>
              {activeLog.ip} / {activeLog.duration}ms
            </div>
            <div>
              <span className="text-slate-400">User-Agent：</span>
              {activeLog.userAgent}
            </div>
            <div>
              <div className="text-slate-400 mb-1">脱敏请求参数：</div>
              <pre className="bg-slate-950 text-slate-100 p-3 rounded-lg text-xs overflow-auto max-h-96 m-0">
                {formatJson(activeLog.detail)}
              </pre>
            </div>
          </div>
        )}
      </Drawer>
    </>
  );
}
