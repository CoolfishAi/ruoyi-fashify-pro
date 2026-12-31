import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, Col, Input, Row, Spin, Tabs } from 'antd';
import { getAdminApiInfraCodegenPreview, getAdminApiInfraCodegenTables, unwrapApi } from '@/api';
import type { GetAdminApiInfraCodegenPreview200Data } from '@/api/generated/model/getAdminApiInfraCodegenPreview200Data';
import type { GetAdminApiInfraCodegenTables200DataItem } from '@/api/generated/model/getAdminApiInfraCodegenTables200DataItem';
import { getFeedback } from '@/utils/feedback';

type TableSummary = GetAdminApiInfraCodegenTables200DataItem;
type PreviewResponse = NonNullable<GetAdminApiInfraCodegenPreview200Data>;

export default function InfraCodegenPage() {
  const [tablesLoading, setTablesLoading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [tableFilter, setTableFilter] = useState('');
  const [selectedTable, setSelectedTable] = useState('');
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [activeFile, setActiveFile] = useState('');

  const tablesSeqRef = useRef(0);
  const previewSeqRef = useRef(0);
  const selectedTableRef = useRef('');

  const filteredTables = useMemo(() => {
    const kw = tableFilter.trim().toLowerCase();
    if (!kw) return tables;
    return tables.filter((t) => t.tableName.toLowerCase().includes(kw));
  }, [tableFilter, tables]);

  const previewTable = useCallback(async (tableName: string) => {
    const seq = ++previewSeqRef.current;
    selectedTableRef.current = tableName;
    setSelectedTable(tableName);
    setPreviewLoading(true);
    try {
      const res = await unwrapApi(getAdminApiInfraCodegenPreview({ tableName }));
      if (seq !== previewSeqRef.current) return;
      setPreview(res);
      setActiveFile(res.files[0]?.filename ?? '');
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      if (seq === previewSeqRef.current) {
        setPreviewLoading(false);
      }
    }
  }, []);

  const loadTables = useCallback(async () => {
    const seq = ++tablesSeqRef.current;
    setTablesLoading(true);
    try {
      const res = await unwrapApi(getAdminApiInfraCodegenTables());
      if (seq !== tablesSeqRef.current) return;
      setTables(res);
      if (!selectedTableRef.current && res.length > 0) {
        await previewTable(res[0].tableName);
      }
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      if (seq === tablesSeqRef.current) {
        setTablesLoading(false);
      }
    }
  }, [previewTable]);

  useEffect(() => {
    void loadTables();
  }, [loadTables]);

  const copyActiveCode = async () => {
    const file = preview?.files.find((f) => f.filename === activeFile);
    if (!file) return;
    await navigator.clipboard?.writeText(file.content).catch(() => {});
    getFeedback().message.success(`已复制 ${file.filename}`);
  };

  const tabItems = useMemo(
    () =>
      (preview?.files ?? []).map((file) => ({
        key: file.filename,
        label: file.filename.split('/').pop() ?? file.filename,
        children: (
          <div>
            <div className="text-xs text-slate-400 font-mono mb-2">{file.filename}</div>
            <pre className="bg-slate-950 text-slate-100 p-4 rounded-lg text-xs overflow-auto max-h-[480px] leading-relaxed m-0">
              <code>{file.content}</code>
            </pre>
          </div>
        ),
      })),
    [preview]
  );

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={6}>
        <Card variant="borderless" className="shadow-sm" styles={{ body: { padding: 16 } }}>
          <div className="flex items-center justify-between mb-3">
            <span className="font-semibold text-sm">PostgreSQL 数据表</span>
            <Button type="link" size="small" className="!px-0" onClick={() => void loadTables()}>
              刷新
            </Button>
          </div>
          <Input
            value={tableFilter}
            onChange={(e) => setTableFilter(e.target.value)}
            placeholder="筛选表名"
            allowClear
            size="small"
            className="mb-3"
          />
          <Spin spinning={tablesLoading}>
            <div className="space-y-1 max-h-[560px] overflow-y-auto">
              {filteredTables.map((t) => (
                <button
                  key={t.tableName}
                  type="button"
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left text-xs transition-colors border-0 cursor-pointer ${
                    selectedTable === t.tableName
                      ? 'bg-blue-600 text-white'
                      : 'bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                  onClick={() => void previewTable(t.tableName)}
                >
                  <span className="font-mono truncate">{t.tableName}</span>
                  <span className="opacity-75 shrink-0 ml-2">{t.columnCount} 列</span>
                </button>
              ))}
              {!tablesLoading && filteredTables.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-400">暂无匹配数据表</div>
              )}
            </div>
          </Spin>
        </Card>
      </Col>

      <Col xs={24} lg={18}>
        <Card variant="borderless" className="shadow-sm">
          <Spin spinning={previewLoading}>
            {!preview ? (
              <div className="py-24 text-center text-slate-400 text-sm">
                请从左侧选择一张 PostgreSQL 表，自动生成 Drizzle Schema、Fastify 路由、Vue 3 / React 19 页面与菜单 SQL
              </div>
            ) : (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <div>
                    <h2 className="font-semibold text-base font-mono m-0">{preview.tableName}</h2>
                    <span className="text-xs text-slate-400">
                      共 {preview.columns.length} 个字段，生成 {preview.files.length} 个标准模板文件
                    </span>
                  </div>
                  <Button type="primary" size="small" onClick={() => void copyActiveCode()}>
                    复制当前文件代码
                  </Button>
                </div>

                <Tabs activeKey={activeFile} onChange={setActiveFile} items={tabItems} />
              </div>
            )}
          </Spin>
        </Card>
      </Col>
    </Row>
  );
}
