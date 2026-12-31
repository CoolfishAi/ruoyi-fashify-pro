import { useCallback, useMemo, useRef, useState } from 'react';
import { ProTable, type ActionType, type ProColumns } from '@ant-design/pro-components';
import { Button, Popconfirm } from 'antd';
import {
  deleteAdminApiSystemOnlineForceLogout,
  getAdminApiSystemOnlinePage,
  unwrapApi,
} from '@/api';
import type { GetAdminApiSystemOnlinePage200DataListItem } from '@/api/generated/model/getAdminApiSystemOnlinePage200DataListItem';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';
import { formatDateTime } from '@/utils/format';

type OnlineSession = GetAdminApiSystemOnlinePage200DataListItem;

type OnlineSearchParams = {
  username?: string;
};

export default function SystemOnlinePage() {
  const actionRef = useRef<ActionType | undefined>(undefined);

  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canDelete = hasPermission('system:online:delete');

  const [totalSessions, setTotalSessions] = useState(0);

  const handleForceLogout = useCallback(async (jti: string) => {
    try {
      await unwrapApi(deleteAdminApiSystemOnlineForceLogout({ jti }));
      getFeedback().message.success('已强制下线');
      await actionRef.current?.reload();
    } catch {
      // Request interceptor surfaces error notification.
    }
  }, []);

  const columns = useMemo<ProColumns<OnlineSession>[]>(
    () => [
      {
        title: '会话 ID',
        dataIndex: 'jti',
        width: 160,
        ellipsis: true,
        hideInSearch: true,
      },
      {
        title: '用户名',
        dataIndex: 'username',
        width: 120,
        fieldProps: {
          placeholder: '按用户名筛选',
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
        title: '租户ID',
        dataIndex: 'tenantId',
        width: 85,
        hideInSearch: true,
      },
      {
        title: '登录 IP',
        dataIndex: 'ip',
        width: 135,
        hideInSearch: true,
      },
      {
        title: '客户端',
        dataIndex: 'userAgent',
        ellipsis: true,
        hideInSearch: true,
      },
      {
        title: '登录时间',
        dataIndex: 'loginTime',
        width: 175,
        hideInSearch: true,
        render: (_, row) => formatDateTime(row.loginTime),
      },
      {
        title: '操作',
        valueType: 'option',
        width: 100,
        fixed: 'right',
        render: (_, row) =>
          canDelete
            ? [
                <Popconfirm
                  key="forceLogout"
                  title="确认强制下线该会话？"
                  onConfirm={() => void handleForceLogout(row.jti)}
                >
                  <Button type="link" size="small" danger>
                    强退
                  </Button>
                </Popconfirm>,
              ]
            : [],
      },
    ],
    [canDelete, handleForceLogout]
  );

  return (
    <ProTable<OnlineSession, OnlineSearchParams>
      rowKey="jti"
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
            getAdminApiSystemOnlinePage({
              pageNo: params.current ?? 1,
              pageSize: params.pageSize ?? 10,
              username: params.username || undefined,
            })
          );
          setTotalSessions(res.total);
          return {
            data: res.list,
            total: res.total,
            success: true,
          };
        } catch {
          setTotalSessions(0);
          return {
            data: [],
            total: 0,
            success: false,
          };
        }
      }}
      toolBarRender={() => [
        <span key="count" className="text-sm text-slate-500">
          当前活跃会话数：{totalSessions}
        </span>,
      ]}
    />
  );
}
