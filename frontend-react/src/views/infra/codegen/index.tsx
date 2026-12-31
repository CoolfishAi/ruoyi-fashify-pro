import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Card,
  Checkbox,
  Col,
  Drawer,
  Form,
  Input,
  Popconfirm,
  Radio,
  Row,
  Select,
  Spin,
  Switch,
  Table,
  Tabs,
  Tag,
  type TableColumnsType,
} from 'antd';
import {
  deleteAdminApiInfraCodegenDelete,
  getAdminApiInfraCodegenDetail,
  getAdminApiInfraCodegenPreview,
  getAdminApiInfraCodegenTables,
  postAdminApiInfraCodegenImport,
  postAdminApiInfraCodegenSync,
  putAdminApiInfraCodegenUpdate,
  unwrapApi,
} from '@/api';
import type { GetAdminApiInfraCodegenPreview200Data } from '@/api/generated/model/getAdminApiInfraCodegenPreview200Data';
import type { GetAdminApiInfraCodegenTables200DataItem } from '@/api/generated/model/getAdminApiInfraCodegenTables200DataItem';
import type { PutAdminApiInfraCodegenUpdateBodyColumnsItemHtmlType } from '@/api/generated/model/putAdminApiInfraCodegenUpdateBodyColumnsItemHtmlType';
import type { PutAdminApiInfraCodegenUpdateBodyColumnsItemListOperationCondition } from '@/api/generated/model/putAdminApiInfraCodegenUpdateBodyColumnsItemListOperationCondition';
import type { PutAdminApiInfraCodegenUpdateBodyColumnsItemTsType } from '@/api/generated/model/putAdminApiInfraCodegenUpdateBodyColumnsItemTsType';
import type { PutAdminApiInfraCodegenUpdateBodyTableTemplateType } from '@/api/generated/model/putAdminApiInfraCodegenUpdateBodyTableTemplateType';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';
import { downloadBlob } from '@/utils/request';

type TableSummary = GetAdminApiInfraCodegenTables200DataItem;
type PreviewResponse = NonNullable<GetAdminApiInfraCodegenPreview200Data>;
type HtmlType = PutAdminApiInfraCodegenUpdateBodyColumnsItemHtmlType;
type TsType = PutAdminApiInfraCodegenUpdateBodyColumnsItemTsType;
type ConditionType = PutAdminApiInfraCodegenUpdateBodyColumnsItemListOperationCondition;
type TemplateType = PutAdminApiInfraCodegenUpdateBodyTableTemplateType;

const HTML_TYPES: HtmlType[] = [
  'input',
  'textarea',
  'select',
  'radio',
  'switch',
  'datetime',
  'number',
];

const TS_TYPE_OPTIONS: Array<{ label: string; value: TsType }> = [
  { label: 'string', value: 'string' },
  { label: 'number', value: 'number' },
  { label: 'boolean', value: 'boolean' },
];

const CONDITION_OPTIONS: Array<{ label: string; value: ConditionType }> = [
  { label: '=', value: '=' },
  { label: 'LIKE', value: 'LIKE' },
  { label: '>=', value: '>=' },
  { label: '<=', value: '<=' },
];

interface EditableTable {
  id: number;
  tableComment: string;
  moduleName: string;
  businessName: string;
  className: string;
  author: string;
  templateType: TemplateType;
  isTenantScoped: boolean;
  remark: string;
}

interface EditableColumn {
  id: number;
  columnName: string;
  columnComment: string;
  tsType: TsType;
  nullable: boolean;
  htmlType: HtmlType;
  dictType: string;
  listOperation: boolean;
  listOperationCondition: ConditionType;
  listOperationResult: boolean;
  createOperation: boolean;
  updateOperation: boolean;
}

export default function InfraCodegenPage() {
  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canCreate = hasPermission('infra:codegen:create');
  const canUpdate = hasPermission('infra:codegen:update');
  const canDelete = hasPermission('infra:codegen:delete');
  const canDownload = hasPermission('infra:codegen:download');

  const [tablesLoading, setTablesLoading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [tableFilter, setTableFilter] = useState('');
  const [selectedTable, setSelectedTable] = useState('');
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [activeFile, setActiveFile] = useState('');

  const [configOpen, setConfigOpen] = useState(false);
  const [configLoading, setConfigLoading] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [editTable, setEditTable] = useState<EditableTable | null>(null);
  const [editColumns, setEditColumns] = useState<EditableColumn[]>([]);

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
      setActiveFile((prev) =>
        res.files.some((f) => f.filename === prev) ? prev : (res.files[0]?.filename ?? '')
      );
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

  const handleImportCurrent = async () => {
    if (!selectedTable) return;
    setMutating(true);
    try {
      await unwrapApi(postAdminApiInfraCodegenImport({ tableNames: [selectedTable] }));
      getFeedback().message.success('表配置已导入并持久化');
      await loadTables();
      await previewTable(selectedTable);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setMutating(false);
    }
  };

  const openConfigDrawer = async (tableId: number) => {
    setConfigOpen(true);
    setConfigLoading(true);
    setEditTable(null);
    setEditColumns([]);
    try {
      const detail = await unwrapApi(getAdminApiInfraCodegenDetail({ id: tableId }));
      setEditTable({
        id: detail.table.id,
        tableComment: detail.table.tableComment,
        moduleName: detail.table.moduleName,
        businessName: detail.table.businessName,
        className: detail.table.className,
        author: detail.table.author,
        templateType: detail.table.templateType === 'tree' ? 'tree' : 'crud',
        isTenantScoped: detail.table.isTenantScoped,
        remark: detail.table.remark,
      });
      setEditColumns(
        detail.columns.map((c) => ({
          id: c.id,
          columnName: c.columnName,
          columnComment: c.columnComment,
          tsType: (c.tsType === 'number' || c.tsType === 'boolean' ? c.tsType : 'string') as TsType,
          nullable: c.nullable,
          htmlType: (HTML_TYPES.includes(c.htmlType as HtmlType) ? c.htmlType : 'input') as HtmlType,
          dictType: c.dictType,
          listOperation: c.listOperation,
          listOperationCondition: (c.listOperationCondition === 'LIKE' ||
          c.listOperationCondition === '>=' ||
          c.listOperationCondition === '<='
            ? c.listOperationCondition
            : '=') as ConditionType,
          listOperationResult: c.listOperationResult,
          createOperation: c.createOperation,
          updateOperation: c.updateOperation,
        }))
      );
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setConfigLoading(false);
    }
  };

  const updateColumnField = useCallback(
    <K extends keyof EditableColumn>(id: number, field: K, value: EditableColumn[K]) => {
      setEditColumns((prev) => prev.map((col) => (col.id === id ? { ...col, [field]: value } : col)));
    },
    []
  );

  const handleSaveConfig = async () => {
    if (!editTable) return;
    setSavingConfig(true);
    try {
      await unwrapApi(
        putAdminApiInfraCodegenUpdate({
          table: editTable,
          columns: editColumns.map(({ columnName: _cn, ...col }) => col),
        })
      );
      getFeedback().message.success('字段与模板配置已保存');
      setConfigOpen(false);
      await previewTable(selectedTable);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSync = async (tableId: number) => {
    setMutating(true);
    try {
      await unwrapApi(postAdminApiInfraCodegenSync({ id: tableId }));
      getFeedback().message.success('已同步数据库最新列结构');
      await loadTables();
      await previewTable(selectedTable);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setMutating(false);
    }
  };

  const handleDeleteConfig = async (tableId: number) => {
    setMutating(true);
    try {
      await unwrapApi(deleteAdminApiInfraCodegenDelete({ id: tableId }));
      getFeedback().message.success('配置已删除');
      await loadTables();
      await previewTable(selectedTable);
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setMutating(false);
    }
  };

  const handleDownloadZip = async () => {
    if (!preview) return;
    const params = preview.tableId
      ? { tableId: preview.tableId }
      : { tableName: preview.tableName };
    try {
      await downloadBlob('/infra/codegen/download', params, `${preview.tableName}-codegen.zip`);
    } catch {
      // downloadBlob surfaces error notification.
    }
  };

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
            <pre className="bg-slate-950 text-slate-100 p-4 rounded-lg text-xs overflow-auto max-h-[500px] leading-relaxed m-0">
              <code>{file.content}</code>
            </pre>
          </div>
        ),
      })),
    [preview]
  );

  const editColumnDefs = useMemo<TableColumnsType<EditableColumn>>(
    () => [
      {
        title: '列名',
        dataIndex: 'columnName',
        width: 135,
        fixed: 'left',
      },
      {
        title: '字段标签',
        dataIndex: 'columnComment',
        width: 130,
        render: (val: string, row) => (
          <Input
            size="small"
            value={val}
            onChange={(e) => updateColumnField(row.id, 'columnComment', e.target.value)}
          />
        ),
      },
      {
        title: 'TS 类型',
        dataIndex: 'tsType',
        width: 105,
        render: (val: TsType, row) => (
          <Select
            size="small"
            className="w-full"
            value={val}
            options={TS_TYPE_OPTIONS}
            onChange={(next) => updateColumnField(row.id, 'tsType', next)}
          />
        ),
      },
      {
        title: '表单控件',
        dataIndex: 'htmlType',
        width: 115,
        render: (val: HtmlType, row) => (
          <Select
            size="small"
            className="w-full"
            value={val}
            options={HTML_TYPES.map((ht) => ({ label: ht, value: ht }))}
            onChange={(next) => updateColumnField(row.id, 'htmlType', next)}
          />
        ),
      },
      {
        title: '字典类型',
        dataIndex: 'dictType',
        width: 140,
        render: (val: string, row) => (
          <Input
            size="small"
            value={val}
            placeholder="可选"
            onChange={(e) => updateColumnField(row.id, 'dictType', e.target.value)}
          />
        ),
      },
      {
        title: '查询',
        dataIndex: 'listOperation',
        width: 55,
        align: 'center',
        render: (val: boolean, row) => (
          <Checkbox
            checked={val}
            onChange={(e) => updateColumnField(row.id, 'listOperation', e.target.checked)}
          />
        ),
      },
      {
        title: '条件',
        dataIndex: 'listOperationCondition',
        width: 88,
        render: (val: ConditionType, row) => (
          <Select
            size="small"
            className="w-full"
            value={val}
            options={CONDITION_OPTIONS}
            onChange={(next) => updateColumnField(row.id, 'listOperationCondition', next)}
          />
        ),
      },
      {
        title: '列表',
        dataIndex: 'listOperationResult',
        width: 55,
        align: 'center',
        render: (val: boolean, row) => (
          <Checkbox
            checked={val}
            onChange={(e) => updateColumnField(row.id, 'listOperationResult', e.target.checked)}
          />
        ),
      },
      {
        title: '新增',
        dataIndex: 'createOperation',
        width: 55,
        align: 'center',
        render: (val: boolean, row) => (
          <Checkbox
            checked={val}
            onChange={(e) => updateColumnField(row.id, 'createOperation', e.target.checked)}
          />
        ),
      },
      {
        title: '编辑',
        dataIndex: 'updateOperation',
        width: 55,
        align: 'center',
        render: (val: boolean, row) => (
          <Checkbox
            checked={val}
            onChange={(e) => updateColumnField(row.id, 'updateOperation', e.target.checked)}
          />
        ),
      },
    ],
    [updateColumnField]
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
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-xs transition-colors border-0 cursor-pointer ${
                    selectedTable === t.tableName
                      ? 'bg-blue-600 text-white'
                      : 'bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                  onClick={() => void previewTable(t.tableName)}
                >
                  <span className="font-mono truncate">{t.tableName}</span>
                  <span className="flex items-center gap-1 shrink-0">
                    {t.imported ? (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] ${
                          selectedTable === t.tableName
                            ? 'bg-white/20 text-white'
                            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                        }`}
                      >
                        已配
                      </span>
                    ) : null}
                    <span className="opacity-75">{t.columnCount} 列</span>
                  </span>
                </button>
              ))}
              {!tablesLoading && filteredTables.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">暂无匹配数据表</div>
              ) : null}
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
                    <div className="flex items-center gap-2">
                      <h2 className="font-semibold text-base font-mono m-0">{preview.tableName}</h2>
                      {preview.tableId ? (
                        <Tag color="success">已持久化配置 #{preview.tableId}</Tag>
                      ) : (
                        <Tag>实时预览</Tag>
                      )}
                    </div>
                    <span className="text-xs text-slate-400">
                      共 {preview.columns.length} 个字段，生成 {preview.files.length} 个标准模板文件
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!preview.tableId ? (
                      canCreate ? (
                        <Button
                          type="primary"
                          size="small"
                          className="!bg-emerald-600 hover:!bg-emerald-500"
                          loading={mutating}
                          onClick={() => void handleImportCurrent()}
                        >
                          导入配置
                        </Button>
                      ) : null
                    ) : (
                      <>
                        {canUpdate ? (
                          <Button
                            size="small"
                            className="!text-amber-600 !border-amber-500 hover:!text-amber-500"
                            onClick={() => void openConfigDrawer(preview.tableId!)}
                          >
                            编辑配置
                          </Button>
                        ) : null}
                        {canUpdate ? (
                          <Button
                            size="small"
                            loading={mutating}
                            onClick={() => void handleSync(preview.tableId!)}
                          >
                            同步表结构
                          </Button>
                        ) : null}
                        {canDelete ? (
                          <Popconfirm
                            title="确认删除已保存的代码生成配置？"
                            onConfirm={() => void handleDeleteConfig(preview.tableId!)}
                          >
                            <Button danger size="small">
                              删除配置
                            </Button>
                          </Popconfirm>
                        ) : null}
                      </>
                    )}
                    {canDownload ? (
                      <Button type="primary" ghost size="small" onClick={() => void handleDownloadZip()}>
                        下载 ZIP
                      </Button>
                    ) : null}
                    <Button type="primary" size="small" onClick={() => void copyActiveCode()}>
                      复制当前文件代码
                    </Button>
                  </div>
                </div>

                <Tabs activeKey={activeFile} onChange={setActiveFile} items={tabItems} />
              </div>
            )}
          </Spin>
        </Card>
      </Col>

      <Drawer
        open={configOpen}
        title="表与字段生成配置"
        size={920}
        destroyOnHidden
        onClose={() => setConfigOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <Button onClick={() => setConfigOpen(false)}>取消</Button>
            <Button
              type="primary"
              loading={savingConfig}
              disabled={!editTable}
              onClick={() => void handleSaveConfig()}
            >
              保存
            </Button>
          </div>
        }
      >
        <Spin spinning={configLoading}>
          {editTable ? (
            <div className="space-y-4">
              <Form layout="horizontal" labelCol={{ span: 6 }} wrapperCol={{ span: 18 }} size="small">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                  <Form.Item label="表注释">
                    <Input
                      value={editTable.tableComment}
                      onChange={(e) =>
                        setEditTable((prev) =>
                          prev ? { ...prev, tableComment: e.target.value } : prev
                        )
                      }
                    />
                  </Form.Item>
                  <Form.Item label="模块目录">
                    <Input
                      value={editTable.moduleName}
                      placeholder="如 biz / system / infra"
                      onChange={(e) =>
                        setEditTable((prev) =>
                          prev ? { ...prev, moduleName: e.target.value } : prev
                        )
                      }
                    />
                  </Form.Item>
                  <Form.Item label="路由业务名">
                    <Input
                      value={editTable.businessName}
                      placeholder="kebab-case"
                      onChange={(e) =>
                        setEditTable((prev) =>
                          prev ? { ...prev, businessName: e.target.value } : prev
                        )
                      }
                    />
                  </Form.Item>
                  <Form.Item label="类名 (Pascal)">
                    <Input
                      value={editTable.className}
                      placeholder="如 BizOrder"
                      onChange={(e) =>
                        setEditTable((prev) =>
                          prev ? { ...prev, className: e.target.value } : prev
                        )
                      }
                    />
                  </Form.Item>
                  <Form.Item label="模板类型">
                    <Radio.Group
                      optionType="button"
                      value={editTable.templateType}
                      options={[
                        { label: '分页 CRUD', value: 'crud' },
                        { label: '树形结构', value: 'tree' },
                      ]}
                      onChange={(e) =>
                        setEditTable((prev) =>
                          prev ? { ...prev, templateType: e.target.value as TemplateType } : prev
                        )
                      }
                    />
                  </Form.Item>
                  <Form.Item label="多租户表">
                    <Switch
                      checked={editTable.isTenantScoped}
                      onChange={(checked) =>
                        setEditTable((prev) =>
                          prev ? { ...prev, isTenantScoped: checked } : prev
                        )
                      }
                    />
                  </Form.Item>
                </div>
              </Form>

              <Table<EditableColumn>
                rowKey="id"
                size="small"
                bordered
                pagination={false}
                dataSource={editColumns}
                columns={editColumnDefs}
                scroll={{ x: 960, y: 460 }}
              />
            </div>
          ) : null}
        </Spin>
      </Drawer>
    </Row>
  );
}
