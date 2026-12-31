import { useCallback, useEffect, useMemo, useState, type FC, type ReactNode } from 'react';
import {
  ApiOutlined,
  ClockCircleOutlined,
  DesktopOutlined,
  FolderOpenOutlined,
  IdcardOutlined,
  ReloadOutlined,
  SolutionOutlined,
  ThunderboltOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  Button,
  Card,
  Col,
  Empty,
  Row,
  Skeleton,
  Statistic,
  Table,
  Tag,
  Tooltip,
  type TableColumnsType,
} from 'antd';
import { useNavigate } from 'react-router-dom';
import { getAdminApiInfraMonitorOverview, unwrapApi } from '@/api';
import { useAuthStore } from '@/store/auth';
import { usePermissionStore } from '@/store/permission';
import { formatDateTime } from '@/utils/format';

interface OverviewCounts {
  users: number;
  roles: number;
  tenants: number;
  configs: number;
  files: number;
  jobs: number;
  onlineUsers: number;
}

interface RecentLogRow {
  id: number;
  username: string;
  module: string;
  method: string;
  url: string;
  resultCode: number;
  duration: number;
  createTime: string;
}

interface TrendPoint {
  date: string;
  operates: number;
  logins: number;
}

const INITIAL_COUNTS: OverviewCounts = {
  users: 0,
  roles: 0,
  tenants: 0,
  configs: 0,
  files: 0,
  jobs: 0,
  onlineUsers: 0,
};

interface ShortcutItem {
  label: string;
  path: string;
  icon: ReactNode;
  perm: string;
  desc: string;
}

const SHORTCUTS: ShortcutItem[] = [
  {
    label: '用户管理',
    path: '/system/user',
    icon: <UserOutlined />,
    perm: 'system:user:query',
    desc: '维护租户账号与部门',
  },
  {
    label: '角色权限',
    path: '/system/role',
    icon: <IdcardOutlined />,
    perm: 'system:role:query',
    desc: '菜单与数据范围授权',
  },
  {
    label: '文件空间',
    path: '/infra/file',
    icon: <FolderOpenOutlined />,
    perm: 'infra:file:query',
    desc: '图片与文档统一管理',
  },
  {
    label: '定时任务',
    path: '/infra/job',
    icon: <ClockCircleOutlined />,
    perm: 'infra:job:query',
    desc: '调度与手工触发日志',
  },
  {
    label: '代码生成',
    path: '/infra/codegen',
    icon: <ThunderboltOutlined />,
    perm: 'infra:codegen:query',
    desc: '预览全栈 CRUD 模板',
  },
  {
    label: '系统监控',
    path: '/infra/monitor',
    icon: <DesktopOutlined />,
    perm: 'infra:monitor:query',
    desc: 'PG / Redis / 运行时',
  },
];

export const DashboardPage: FC = () => {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const roles = usePermissionStore((state) => state.roles);
  usePermissionStore((state) => state.permissions);
  const hasPermission = usePermissionStore((state) => state.hasPermission);

  const [loading, setLoading] = useState(true);
  const [counts, setCounts] = useState<OverviewCounts>(INITIAL_COUNTS);
  const [recentLogs, setRecentLogs] = useState<RecentLogRow[]>([]);
  const [trend, setTrend] = useState<TrendPoint[]>([]);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await unwrapApi(getAdminApiInfraMonitorOverview());
      setCounts(res.counts);
      setRecentLogs(res.recentLogs);
      setTrend(res.trend);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const displayName = user?.nickname || user?.username || '用户';

  const statCards = useMemo(
    () => [
      { label: '用户总数', value: counts.users, icon: <UserOutlined />, color: '#1677ff' },
      { label: '在线会话', value: counts.onlineUsers, icon: <ApiOutlined />, color: '#10b981' },
      { label: '角色数量', value: counts.roles, icon: <IdcardOutlined />, color: '#4f46e5' },
      { label: '租户数量', value: counts.tenants, icon: <SolutionOutlined />, color: '#d97706' },
      { label: '文件空间', value: counts.files, icon: <FolderOpenOutlined />, color: '#0891b2' },
      { label: '定时任务', value: counts.jobs, icon: <ClockCircleOutlined />, color: '#e11d48' },
    ],
    [counts]
  );

  const visibleShortcuts = useMemo(
    () => SHORTCUTS.filter((item) => hasPermission(item.perm)),
    [hasPermission]
  );

  const maxTrendValue = useMemo(
    () => Math.max(1, ...trend.flatMap((d) => [d.operates, d.logins])),
    [trend]
  );

  const calcBarHeight = (value: number): string => {
    if (value <= 0) return '6px';
    return `${Math.max(12, Math.round((value / maxTrendValue) * 100))}%`;
  };

  const columns: TableColumnsType<RecentLogRow> = [
    { title: '操作人', dataIndex: 'username', width: 110 },
    { title: '模块', dataIndex: 'module', width: 140 },
    {
      title: '方法',
      dataIndex: 'method',
      width: 90,
      render: (method: string) => {
        const color =
          method === 'DELETE' ? 'error' : method === 'POST' ? 'success' : 'warning';
        return <Tag color={color}>{method}</Tag>;
      },
    },
    { title: '请求地址', dataIndex: 'url', ellipsis: true },
    {
      title: '耗时',
      dataIndex: 'duration',
      width: 90,
      render: (duration: number) => `${duration}ms`,
    },
    {
      title: '时间',
      dataIndex: 'createTime',
      width: 175,
      render: (createTime: string) => formatDateTime(createTime),
    },
  ];

  return (
    <div className="space-y-4">
      <Card
        variant="borderless"
        className="shadow-sm bg-gradient-to-r from-blue-50/80 via-white to-indigo-50/60 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800/80"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-slate-800 dark:text-slate-100 m-0">
              欢迎回来，{displayName}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 mb-2">
              RuoYi-Fastify-Pro · React 19 + Ant Design v6 多租户企业级管理控制台
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Tag color="processing">租户 #{user?.tenantId ?? 1}</Tag>
              {user?.isPlatformAdmin ? <Tag color="gold">平台管理员</Tag> : null}
              {roles.map((role) => (
                <Tag key={role}>{role}</Tag>
              ))}
            </div>
          </div>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void fetchOverview()}>
            刷新数据
          </Button>
        </div>
      </Card>

      <Row gutter={[16, 16]}>
        {statCards.map((card) => (
          <Col key={card.label} xs={12} sm={8} xl={4}>
            <Card variant="borderless" className="shadow-sm h-full">
              <Skeleton loading={loading} active paragraph={{ rows: 1 }} title={false}>
                <Statistic
                  title={
                    <span className="flex items-center justify-between text-xs">
                      <span>{card.label}</span>
                      <span style={{ color: card.color }} className="text-base">
                        {card.icon}
                      </span>
                    </span>
                  }
                  value={card.value}
                  styles={{ content: { fontWeight: 700, marginTop: 4 } }}
                />
              </Skeleton>
            </Card>
          </Col>
        ))}
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={16}>
          <Card
            variant="borderless"
            className="shadow-sm h-full"
            title="近 7 天审计与登录趋势"
            extra={
              <div className="flex items-center gap-4 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-sm"
                    style={{ backgroundColor: '#1677ff' }}
                  />
                  操作次数
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-sm"
                    style={{ backgroundColor: '#10b981' }}
                  />
                  登录次数
                </span>
              </div>
            }
          >
            {trend.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无趋势数据" />
            ) : (
              <div className="h-56 flex items-end justify-between gap-2 sm:gap-4 pt-6 px-2 border-0 border-b border-solid border-slate-100 dark:border-slate-800">
                {trend.map((day) => (
                  <Tooltip
                    key={day.date}
                    title={
                      <div className="text-xs space-y-0.5">
                        <div className="font-medium">{day.date}</div>
                        <div>操作次数：{day.operates}</div>
                        <div>登录次数：{day.logins}</div>
                      </div>
                    }
                  >
                    <div className="flex-1 flex flex-col items-center gap-2 min-w-0 cursor-pointer group">
                      <div className="w-full h-40 flex items-end justify-center gap-1.5">
                        <div
                          className="w-3 sm:w-4 rounded-t transition-all group-hover:opacity-85"
                          style={{
                            height: calcBarHeight(day.operates),
                            backgroundColor: '#1677ff',
                          }}
                        />
                        <div
                          className="w-3 sm:w-4 rounded-t transition-all group-hover:opacity-85"
                          style={{
                            height: calcBarHeight(day.logins),
                            backgroundColor: '#10b981',
                          }}
                        />
                      </div>
                      <span className="text-[11px] sm:text-xs text-slate-500 truncate w-full text-center">
                        {day.date}
                      </span>
                    </div>
                  </Tooltip>
                ))}
              </div>
            )}
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <Card variant="borderless" className="shadow-sm h-full" title="快捷入口">
            {visibleShortcuts.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无可用快捷入口" />
            ) : (
              <Row gutter={[10, 10]}>
                {visibleShortcuts.map((item) => (
                  <Col key={item.path} span={12}>
                    <button
                      type="button"
                      onClick={() => navigate(item.path)}
                      className="w-full p-3 rounded-lg border border-solid border-slate-200 dark:border-slate-700 bg-transparent hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100">
                        <span
                          className="text-base"
                          style={{ color: 'var(--ant-color-primary, #1677ff)' }}
                        >
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 truncate">{item.desc}</div>
                    </button>
                  </Col>
                ))}
              </Row>
            )}
          </Card>
        </Col>
      </Row>

      <Card
        variant="borderless"
        className="shadow-sm"
        title="最近操作记录"
        extra={
          <Button type="link" onClick={() => void fetchOverview()} style={{ paddingInline: 0 }}>
            刷新
          </Button>
        }
      >
        <Table<RecentLogRow>
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={recentLogs}
          columns={columns}
          pagination={false}
          scroll={{ x: 760 }}
        />
      </Card>
    </div>
  );
};

export default DashboardPage;
