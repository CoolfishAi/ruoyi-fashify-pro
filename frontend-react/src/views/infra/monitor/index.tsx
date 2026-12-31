import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, Col, Descriptions, Row, Switch, Tag, type DescriptionsProps } from 'antd';
import {
  getAdminApiInfraMonitorHealth,
  getAdminApiInfraMonitorRedis,
  getAdminApiInfraMonitorServer,
  unwrapApi,
} from '@/api';
import type { GetAdminApiInfraMonitorHealth200Data } from '@/api/generated/model/getAdminApiInfraMonitorHealth200Data';
import type { GetAdminApiInfraMonitorRedis200Data } from '@/api/generated/model/getAdminApiInfraMonitorRedis200Data';
import type { GetAdminApiInfraMonitorServer200Data } from '@/api/generated/model/getAdminApiInfraMonitorServer200Data';
import { formatUptime } from '@/utils/format';

type HealthData = NonNullable<GetAdminApiInfraMonitorHealth200Data>;
type ServerData = NonNullable<GetAdminApiInfraMonitorServer200Data>;
type RedisData = NonNullable<GetAdminApiInfraMonitorRedis200Data>;

export default function InfraMonitorPage() {
  const [loading, setLoading] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [healthState, setHealthState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [health, setHealth] = useState<HealthData | null>(null);
  const [server, setServer] = useState<ServerData | null>(null);
  const [redis, setRedis] = useState<RedisData | null>(null);

  const refreshSeqRef = useRef(0);

  const refreshAll = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    setLoading(true);
    try {
      const [h, s, r] = await Promise.all([
        unwrapApi(getAdminApiInfraMonitorHealth()),
        unwrapApi(getAdminApiInfraMonitorServer()),
        unwrapApi(getAdminApiInfraMonitorRedis()),
      ]);
      if (seq !== refreshSeqRef.current) return;
      setHealth(h);
      setServer(s);
      setRedis(r);
      setHealthState(h.status === 'ok' ? 'ok' : 'error');
    } catch {
      if (seq !== refreshSeqRef.current) return;
      setHealthState('error');
    } finally {
      if (seq === refreshSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      void refreshAll();
    }, 10_000);
    return () => clearInterval(timer);
  }, [autoRefresh, refreshAll]);

  const docsUrl = `${window.location.protocol}//${window.location.hostname}:3000/docs`;

  const hitRate = useMemo(() => {
    if (!redis) return '-';
    const total = redis.keyspaceHits + redis.keyspaceMisses;
    if (total === 0) return '暂无统计';
    return `${((redis.keyspaceHits / total) * 100).toFixed(1)}%`;
  }, [redis]);

  const serverItems = useMemo<DescriptionsProps['items']>(() => {
    if (!server) return [];
    return [
      { key: 'nodeVersion', label: 'Node 版本', children: server.nodeVersion },
      { key: 'arch', label: '系统架构', children: `${server.platform} / ${server.arch}` },
      { key: 'cpuCores', label: 'CPU 核心', children: `${server.cpuCores} 核` },
      { key: 'uptime', label: '运行时长', children: formatUptime(server.uptimeSeconds) },
      { key: 'rss', label: '进程 RSS', children: `${server.memory.rssMb} MB` },
      {
        key: 'heap',
        label: 'V8 堆内存',
        children: `${server.memory.heapUsedMb} / ${server.memory.heapTotalMb} MB`,
      },
      { key: 'totalMem', label: '系统总内存', children: `${server.memory.totalMb} MB` },
      { key: 'freeMem', label: '系统可用内存', children: `${server.memory.freeMb} MB` },
    ];
  }, [server]);

  const redisItems = useMemo<DescriptionsProps['items']>(() => {
    if (!redis) return [];
    return [
      { key: 'version', label: 'Redis 版本', children: redis.version },
      { key: 'dbSize', label: '当前键总数', children: redis.dbSize },
      { key: 'usedMemory', label: '已用内存', children: redis.usedMemoryHuman },
      { key: 'clients', label: '连接客户端', children: redis.connectedClients },
      { key: 'hits', label: '命中次数', children: redis.keyspaceHits },
      { key: 'misses', label: '未命中次数', children: redis.keyspaceMisses },
      { key: 'hitRate', label: '命中率', span: 2, children: hitRate },
    ];
  }, [hitRate, redis]);

  const healthTagColor =
    healthState === 'ok' ? 'success' : healthState === 'loading' ? 'default' : 'error';
  const healthTagLabel =
    healthState === 'ok' ? '全链路健康' : healthState === 'loading' ? '检查中...' : '服务异常';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Tag color={healthTagColor}>{healthTagLabel}</Tag>
          {health && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              PostgreSQL {health.postgres.ok ? `${health.postgres.latencyMs}ms` : '异常'} · Redis{' '}
              {health.redis.ok ? `${health.redis.latencyMs}ms` : '异常'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Switch
              id="monitor-auto-refresh"
              size="small"
              checked={autoRefresh}
              onChange={setAutoRefresh}
            />
            <label htmlFor="monitor-auto-refresh" className="cursor-pointer">
              每 10s 刷新
            </label>
          </span>
          <Button type="primary" size="small" loading={loading} onClick={() => void refreshAll()}>
            立即刷新
          </Button>
        </div>
      </div>

      <Row gutter={[20, 20]}>
        <Col xs={24} lg={12}>
          <Card variant="borderless" className="shadow-sm h-full">
            <h2 className="font-semibold text-base mb-4 mt-0">Node.js 运行时与主机信息</h2>
            {server && <Descriptions column={2} bordered size="small" items={serverItems} />}
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card variant="borderless" className="shadow-sm h-full">
            <h2 className="font-semibold text-base mb-4 mt-0">Redis 缓存与会话状态</h2>
            {redis && <Descriptions column={2} bordered size="small" items={redisItems} />}
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} md={12}>
          <Card variant="borderless" className="shadow-sm h-full">
            <div className="text-sm font-semibold">OpenAPI / Swagger 契约文档</div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-0">
              后端所有接口均提供 Zod 强类型入参与出参定义，可直接驱动 Orval 自动代码生成。
            </p>
            <div className="mt-3 flex gap-3">
              {health?.docsEnabled ? (
                <a
                  href={docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm text-blue-600 hover:underline"
                >
                  打开 Swagger UI
                </a>
              ) : (
                <span className="text-xs text-slate-400">生产环境已默认关闭在线文档</span>
              )}
            </div>
          </Card>
        </Col>

        <Col xs={24} md={12}>
          <Card variant="borderless" className="shadow-sm h-full">
            <div className="text-sm font-semibold">Prometheus & Grafana 监控栈</div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-0">
              指标端点已对接 <code>docker-compose.monitor.yml</code> 中的 Prometheus 采集器。
            </p>
            <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              端点路径：<code>/metrics</code>（生产可通过 <code>METRICS_TOKEN</code> 保护）
            </div>
          </Card>
        </Col>
      </Row>
    </div>
  );
}
