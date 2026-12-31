import { and, asc, count, desc, eq, ilike, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { db, pool } from '@/framework/database';
import {
  auditCreateFields,
  auditUpdateFields,
  escapeLike,
  notDeletedWhere,
  softDeleteValues,
} from '@/framework/database/tenant-repository';
import { ok, pageResult } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, okSchema, pageSchema, toIso } from '@/framework/response/schemas';
import { requirePermission, requirePlatformAdmin } from '@/framework/security/auth';
import { createZipBuffer } from '@/framework/utils/zip';
import { infraCodegenColumn, infraCodegenTable } from './schema';

const HTML_TYPES = ['input', 'textarea', 'select', 'radio', 'switch', 'datetime', 'number'] as const;
const QUERY_CONDITIONS = ['=', 'LIKE', '>=', '<='] as const;
const TEMPLATE_TYPES = ['crud', 'tree'] as const;

type HtmlType = (typeof HTML_TYPES)[number];
type QueryCondition = (typeof QUERY_CONDITIONS)[number];
type TemplateType = (typeof TEMPLATE_TYPES)[number];

interface IntrospectedColumn {
  columnName: string;
  columnComment: string;
  dataType: string;
  isNullable: boolean;
  maxLength: number | null;
  primaryKey: boolean;
  ordinalPosition: number;
}

interface EffectiveTableConfig {
  id: number | null;
  tableName: string;
  tableComment: string;
  moduleName: string;
  businessName: string;
  className: string;
  author: string;
  templateType: TemplateType;
  isTenantScoped: boolean;
}

interface EffectiveColumnConfig {
  columnName: string;
  columnComment: string;
  dataType: string;
  tsType: string;
  maxLength: number | null;
  nullable: boolean;
  primaryKey: boolean;
  ordinalPosition: number;
  htmlType: HtmlType;
  dictType: string;
  listOperation: boolean;
  listOperationCondition: QueryCondition;
  listOperationResult: boolean;
  createOperation: boolean;
  updateOperation: boolean;
}

const BASE_AUDIT_COLS = new Set(['id', 'creator', 'create_time', 'updater', 'update_time', 'deleted', 'tenant_id']);

function toCamel(input: string): string {
  return input.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function toPascal(input: string): string {
  const camel = toCamel(input);
  return camel.charAt(0).toUpperCase() + camel.slice(1);
}

function toKebab(input: string): string {
  return input.replace(/_/g, '-');
}

function inferTsType(dataType: string): string {
  if (dataType.includes('int') || dataType === 'numeric' || dataType === 'double precision' || dataType === 'real') {
    return 'number';
  }
  if (dataType === 'boolean') return 'boolean';
  return 'string';
}

function inferHtmlType(col: IntrospectedColumn): HtmlType {
  const name = col.columnName.toLowerCase();
  if (col.dataType === 'boolean') return 'switch';
  if (col.dataType.includes('timestamp') || col.dataType === 'date') return 'datetime';
  if (name === 'status' || name.endsWith('_status') || name === 'type' || name.endsWith('_type')) return 'select';
  if (col.dataType === 'text' || name.includes('remark') || name.includes('content') || name.includes('desc')) {
    return 'textarea';
  }
  if (col.dataType.includes('int') || col.dataType === 'numeric') return 'number';
  return 'input';
}

function inferDictType(col: IntrospectedColumn): string {
  const name = col.columnName.toLowerCase();
  if (name === 'status') return 'sys_common_status';
  return '';
}

function buildDefaultColumnConfig(col: IntrospectedColumn): EffectiveColumnConfig {
  const isAudit = BASE_AUDIT_COLS.has(col.columnName);
  const name = col.columnName.toLowerCase();
  const tsType = inferTsType(col.dataType);
  const isQueryable =
    !isAudit && (name.includes('name') || name.includes('code') || name.includes('title') || name === 'status');
  const condition: QueryCondition =
    tsType === 'string' && (name.includes('name') || name.includes('title') || name.includes('code')) ? 'LIKE' : '=';

  return {
    columnName: col.columnName,
    columnComment: col.columnComment || toCamel(col.columnName),
    dataType: col.dataType,
    tsType,
    maxLength: col.maxLength,
    nullable: col.isNullable,
    primaryKey: col.primaryKey,
    ordinalPosition: col.ordinalPosition,
    htmlType: inferHtmlType(col),
    dictType: inferDictType(col),
    listOperation: isQueryable,
    listOperationCondition: condition,
    listOperationResult: !isAudit && col.dataType !== 'text' && col.dataType !== 'jsonb',
    createOperation: !isAudit && !col.primaryKey,
    updateOperation: !isAudit && !col.primaryKey,
  };
}

function buildDefaultTableConfig(tableName: string, tableComment: string, cols: IntrospectedColumn[]): EffectiveTableConfig {
  const hasTenant = cols.some((c) => c.columnName === 'tenant_id');
  const hasParentId = cols.some((c) => c.columnName === 'parent_id');
  const businessName = toKebab(tableName.replace(/^(sys|infra|biz)_/, ''));
  return {
    id: null,
    tableName,
    tableComment: tableComment || toPascal(tableName),
    moduleName: 'biz',
    businessName,
    className: toPascal(tableName),
    author: 'ruoyi',
    templateType: hasParentId ? 'tree' : 'crud',
    isTenantScoped: hasTenant,
  };
}

async function introspectTable(tableName: string): Promise<{ tableComment: string; columns: IntrospectedColumn[] }> {
  const [tableMetaRes, colsRes] = await Promise.all([
    pool.query<{ table_comment: string | null }>(
      `SELECT obj_description(c.oid, 'pg_class') AS table_comment
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = $1 AND c.relkind = 'r'`,
      [tableName]
    ),
    pool.query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      character_maximum_length: number | null;
      ordinal_position: number;
      column_comment: string | null;
      is_pk: boolean;
    }>(
      `SELECT
         c.column_name,
         c.data_type,
         c.is_nullable,
         c.character_maximum_length,
         c.ordinal_position,
         col_description(pgc.oid, c.ordinal_position) AS column_comment,
         EXISTS (
           SELECT 1
           FROM information_schema.table_constraints tc
           JOIN information_schema.key_column_usage kcu
             ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
           WHERE tc.table_schema = c.table_schema
             AND tc.table_name = c.table_name
             AND tc.constraint_type = 'PRIMARY KEY'
             AND kcu.column_name = c.column_name
         ) AS is_pk
       FROM information_schema.columns c
       JOIN pg_class pgc ON pgc.relname = c.table_name
       JOIN pg_namespace pgn ON pgn.oid = pgc.relnamespace AND pgn.nspname = c.table_schema
       WHERE c.table_schema = 'public' AND c.table_name = $1
       ORDER BY c.ordinal_position`,
      [tableName]
    ),
  ]);

  if (colsRes.rows.length === 0) {
    throw new BizError(404, `数据表 ${tableName} 不存在`, 404);
  }

  return {
    tableComment: tableMetaRes.rows[0]?.table_comment ?? '',
    columns: colsRes.rows.map((r) => ({
      columnName: r.column_name,
      columnComment: r.column_comment ?? '',
      dataType: r.data_type,
      isNullable: r.is_nullable === 'YES',
      maxLength: r.character_maximum_length,
      primaryKey: Boolean(r.is_pk),
      ordinalPosition: Number(r.ordinal_position),
    })),
  };
}

function drizzleColumnLine(col: EffectiveColumnConfig, usedImports: Set<string>): string {
  const prop = toCamel(col.columnName);
  const notNull = col.nullable ? '' : '.notNull()';
  if (col.dataType.includes('int')) {
    usedImports.add('integer');
    return `  ${prop}: integer('${col.columnName}').default(0)${notNull},`;
  }
  if (col.dataType === 'boolean') {
    usedImports.add('boolean');
    return `  ${prop}: boolean('${col.columnName}').default(false)${notNull},`;
  }
  if (col.dataType.includes('timestamp')) {
    usedImports.add('timestamp');
    return `  ${prop}: timestamp('${col.columnName}', { withTimezone: true })${notNull},`;
  }
  if (col.dataType === 'text') {
    usedImports.add('text');
    return `  ${prop}: text('${col.columnName}').default('')${notNull},`;
  }
  if (col.dataType === 'jsonb') {
    usedImports.add('jsonb');
    return `  ${prop}: jsonb('${col.columnName}').default([])${notNull},`;
  }
  usedImports.add('varchar');
  const len = col.maxLength && col.maxLength > 0 ? col.maxLength : 128;
  return `  ${prop}: varchar('${col.columnName}', { length: ${len} }).default('')${notNull},`;
}

function zodFieldLine(col: EffectiveColumnConfig, forBody = false): string {
  const prop = toCamel(col.columnName);
  let base: string;
  if (col.tsType === 'number') {
    base = col.dataType.includes('int') ? 'z.number().int()' : 'z.number()';
  } else if (col.tsType === 'boolean') {
    base = 'z.boolean()';
  } else {
    const maxPart = forBody && col.maxLength && col.maxLength > 0 ? `.max(${col.maxLength})` : '';
    base = `z.string()${maxPart}`;
  }
  if (forBody && col.nullable) {
    base = `${base}.optional()`;
  }
  return `  ${prop}: ${base},`;
}

function queryZodFieldLine(col: EffectiveColumnConfig): string {
  const prop = toCamel(col.columnName);
  if (col.tsType === 'number') {
    return `  ${prop}: z.coerce.number().int().optional(),`;
  }
  if (col.tsType === 'boolean') {
    return `  ${prop}: z.coerce.boolean().optional(),`;
  }
  return `  ${prop}: z.string().optional(),`;
}

function queryConditionExpr(varName: string, col: EffectiveColumnConfig): string {
  const prop = toCamel(col.columnName);
  if (col.listOperationCondition === 'LIKE' && col.tsType === 'string') {
    return `${prop} ? ilike(${varName}.${prop}, \`%\${escapeLike(${prop})}%\`) : undefined`;
  }
  if (col.listOperationCondition === '>=') {
    return `${prop} !== undefined ? gte(${varName}.${prop}, ${prop}) : undefined`;
  }
  if (col.listOperationCondition === '<=') {
    return `${prop} !== undefined ? lte(${varName}.${prop}, ${prop}) : undefined`;
  }
  return `${prop} !== undefined ? eq(${varName}.${prop}, ${prop}) : undefined`;
}

function generateArtifacts(table: EffectiveTableConfig, columns: EffectiveColumnConfig[]) {
  const varName = toCamel(table.tableName);
  const pascalName = table.className || toPascal(table.tableName);
  const moduleName = table.moduleName.replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'biz';
  const modulePascal = toPascal(moduleName);
  const routePrefix = table.businessName.replace(/[^a-z0-9-]/gi, '').toLowerCase() || toKebab(table.tableName);
  const permPrefix = `${moduleName}:${routePrefix.replace(/-/g, '_')}`;
  const hasTenant = table.isTenantScoped;
  const bizCols = columns.filter((c) => !BASE_AUDIT_COLS.has(c.columnName));
  const queryCols = bizCols.filter((c) => c.listOperation);
  const listCols = bizCols.filter((c) => c.listOperationResult);
  const createCols = bizCols.filter((c) => c.createOperation);
  const updateCols = bizCols.filter((c) => c.updateOperation);
  const effectiveListCols = listCols.length > 0 ? listCols : bizCols.slice(0, 6);
  const effectiveCreateCols = createCols.length > 0 ? createCols : bizCols;
  const effectiveUpdateCols = updateCols.length > 0 ? updateCols : effectiveCreateCols;
  const isTree = table.templateType === 'tree' && bizCols.some((c) => c.columnName === 'parent_id');

  // 1. Drizzle schema.ts
  const pgImports = new Set<string>(['pgTable', 'serial']);
  const colLines = bizCols.map((c) => drizzleColumnLine(c, pgImports));
  const sortedPgImports = [...pgImports].sort().join(', ');
  const schemaCode = [
    `import { ${sortedPgImports} } from 'drizzle-orm/pg-core';`,
    `import { ${hasTenant ? 'tenantColumns' : 'baseColumns'} } from '@/framework/database/base-columns';`,
    '',
    `export const ${varName} = pgTable('${table.tableName}', {`,
    `  id: serial('id').primaryKey(),`,
    ...colLines,
    `  ...${hasTenant ? 'tenantColumns' : 'baseColumns'},`,
    `});`,
  ].join('\n');

  // 2. Fastify routes.ts
  const hasTimestamp = bizCols.some((c) => c.dataType.includes('timestamp'));
  const hasLike = queryCols.some((c) => c.listOperationCondition === 'LIKE' && c.tsType === 'string');
  const hasGte = queryCols.some((c) => c.listOperationCondition === '>=');
  const hasLte = queryCols.some((c) => c.listOperationCondition === '<=');

  const drizzleOps = new Set<string>(['eq']);
  if (!isTree) {
    drizzleOps.add('count');
    drizzleOps.add('desc');
  } else {
    drizzleOps.add('asc');
  }
  if (hasLike) drizzleOps.add('ilike');
  if (hasGte) drizzleOps.add('gte');
  if (hasLte) drizzleOps.add('lte');

  const repoImports = ['auditCreateFields', 'auditUpdateFields', hasTenant ? 'tenantWhere' : 'notDeletedWhere', 'softDeleteValues'];
  if (hasLike) repoImports.push('escapeLike');
  repoImports.sort();

  const schemaImportsList = ['booleanOkSchema', 'idOkSchema', isTree ? 'okSchema' : 'pageSchema'];
  if (hasTimestamp) schemaImportsList.push('toIso');
  schemaImportsList.sort();

  const authImports = hasTenant ? 'requirePermission' : 'requirePermission, requirePlatformAdmin';
  const mutationGuard = (action: string) =>
    hasTenant
      ? `[requirePermission('${permPrefix}:${action}')]`
      : `[requirePlatformAdmin(), requirePermission('${permPrefix}:${action}')]`;

  const whereArgs = [varName, ...queryCols.map((c) => queryConditionExpr(varName, c))];
  const tsMapPart = bizCols
    .filter((c) => c.dataType.includes('timestamp'))
    .map((c) => `, ${toCamel(c.columnName)}: toIso(r.${toCamel(c.columnName)})`)
    .join('');
  const destructQuery = queryCols.map((c) => toCamel(c.columnName));

  const routeCode = [
    `import { ${[...drizzleOps].sort().join(', ')} } from 'drizzle-orm';`,
    `import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';`,
    `import { z } from 'zod';`,
    ...(hasTenant ? [`import { getCurrentTenantId } from '@/framework/context/request-context';`] : []),
    `import { db } from '@/framework/database';`,
    `import { ${repoImports.join(', ')} } from '@/framework/database/tenant-repository';`,
    `import { ${isTree ? 'ok' : 'ok, pageResult'} } from '@/framework/response';`,
    `import { ${schemaImportsList.join(', ')} } from '@/framework/response/schemas';`,
    `import { ${authImports} } from '@/framework/security/auth';`,
    ...(isTree ? [`import { buildTree } from '@/framework/utils/tree';`] : []),
    `import { ${varName} } from './schema';`,
    '',
    `const itemSchema = z.object({`,
    `  id: z.number(),`,
    ...bizCols.map((c) => zodFieldLine(c, false)),
    `});`,
    ...(isTree
      ? [
          '',
          `type ${pascalName}TreeNode = z.infer<typeof itemSchema> & { children?: ${pascalName}TreeNode[] };`,
          `const treeNodeSchema: z.ZodType<${pascalName}TreeNode> = itemSchema.extend({`,
          `  children: z.lazy(() => treeNodeSchema.array()).optional(),`,
          `});`,
        ]
      : []),
    '',
    `const createBodySchema = z.object({`,
    ...effectiveCreateCols.map((c) => zodFieldLine(c, true)),
    `});`,
    '',
    `const updateBodySchema = z.object({`,
    `  id: z.number().int().positive(),`,
    ...effectiveUpdateCols.map((c) => zodFieldLine(c, true)),
    `});`,
    '',
    `export const ${varName}Routes: FastifyPluginAsyncZod = async (app) => {`,
    ...(isTree
      ? [
          `  app.get('/list', {`,
          `    preHandler: [requirePermission('${permPrefix}:query')],`,
          `    schema: {`,
          `      tags: ['${table.tableComment || pascalName}'],`,
          `      querystring: z.object({`,
          ...queryCols.map(queryZodFieldLine),
          `      }),`,
          `      response: { 200: okSchema(z.array(treeNodeSchema)) },`,
          `    },`,
          `  }, async (request) => {`,
          ...(destructQuery.length > 0 ? [`    const { ${destructQuery.join(', ')} } = request.query;`] : []),
          `    const whereClause = ${hasTenant ? 'tenantWhere' : 'notDeletedWhere'}(${whereArgs.join(', ')});`,
          `    const rows = await db.select().from(${varName}).where(whereClause).orderBy(asc(${varName}.id));`,
          `    return ok(buildTree(rows.map((r) => ({ ...r${tsMapPart} }))));`,
          `  });`,
        ]
      : [
          `  app.get('/page', {`,
          `    preHandler: [requirePermission('${permPrefix}:query')],`,
          `    schema: {`,
          `      tags: ['${table.tableComment || pascalName}'],`,
          `      querystring: z.object({`,
          `        pageNo: z.coerce.number().int().min(1).default(1),`,
          `        pageSize: z.coerce.number().int().min(1).max(100).default(10),`,
          ...queryCols.map(queryZodFieldLine),
          `      }),`,
          `      response: { 200: pageSchema(itemSchema) },`,
          `    },`,
          `  }, async (request) => {`,
          `    const { pageNo, pageSize${destructQuery.length > 0 ? `, ${destructQuery.join(', ')}` : ''} } = request.query;`,
          `    const whereClause = ${hasTenant ? 'tenantWhere' : 'notDeletedWhere'}(${whereArgs.join(', ')});`,
          `    const [{ total }] = await db.select({ total: count() }).from(${varName}).where(whereClause);`,
          `    const rows = await db.select().from(${varName}).where(whereClause).orderBy(desc(${varName}.id)).limit(pageSize).offset((pageNo - 1) * pageSize);`,
          `    return pageResult(rows.map((r) => ({ ...r${tsMapPart} })), total);`,
          `  });`,
        ]),
    '',
    `  app.post('/create', {`,
    `    preHandler: ${mutationGuard('create')},`,
    `    schema: { tags: ['${table.tableComment || pascalName}'], body: createBodySchema, response: { 200: idOkSchema } },`,
    `  }, async (request) => {`,
    `    const [created] = await db.insert(${varName}).values({ ...request.body, ${hasTenant ? 'tenantId: getCurrentTenantId(), ' : ''}...auditCreateFields() }).returning({ id: ${varName}.id });`,
    `    return ok({ id: created.id });`,
    `  });`,
    '',
    `  app.put('/update', {`,
    `    preHandler: ${mutationGuard('update')},`,
    `    schema: { tags: ['${table.tableComment || pascalName}'], body: updateBodySchema, response: { 200: booleanOkSchema } },`,
    `  }, async (request) => {`,
    `    const { id, ...body } = request.body;`,
    `    await db.update(${varName}).set({ ...body, ...auditUpdateFields() }).where(${hasTenant ? 'tenantWhere' : 'notDeletedWhere'}(${varName}, eq(${varName}.id, id)));`,
    `    return ok(true);`,
    `  });`,
    '',
    `  app.delete('/delete', {`,
    `    preHandler: ${mutationGuard('delete')},`,
    `    schema: { tags: ['${table.tableComment || pascalName}'], querystring: z.object({ id: z.coerce.number().int().positive() }), response: { 200: booleanOkSchema } },`,
    `  }, async (request) => {`,
    `    await db.update(${varName}).set(softDeleteValues()).where(${hasTenant ? 'tenantWhere' : 'notDeletedWhere'}(${varName}, eq(${varName}.id, request.query.id)));`,
    `    return ok(true);`,
    `  });`,
    `};`,
  ].join('\n');

  // 3. Frontend Vue 3 CRUD/Tree SFC (Orval-compliant)
  const orvalPageFn = `getAdminApi${modulePascal}${pascalName}${isTree ? 'List' : 'Page'}`;
  const orvalCreateFn = `postAdminApi${modulePascal}${pascalName}Create`;
  const orvalUpdateFn = `putAdminApi${modulePascal}${pascalName}Update`;
  const orvalDeleteFn = `deleteAdminApi${modulePascal}${pascalName}Delete`;
  const hasDictSelect = queryCols.some((c) => Boolean(c.dictType)) || effectiveCreateCols.some((c) => Boolean(c.dictType));
  const hasDictTag = effectiveListCols.some((c) => Boolean(c.dictType));

  const renderSearchInput = (c: EffectiveColumnConfig) => {
    const prop = toCamel(c.columnName);
    const label = c.columnComment || prop;
    if (c.dictType) {
      return `      <DictSelect v-model="query.${prop}" dict-type="${c.dictType}" placeholder="${label}" class="w-40" />`;
    }
    return `      <el-input v-model="query.${prop}" placeholder="${label}" clearable class="w-48" @keyup.enter="handleSearch" />`;
  };

  const renderTableCol = (c: EffectiveColumnConfig) => {
    const prop = toCamel(c.columnName);
    const label = c.columnComment || prop;
    if (c.dictType) {
      return [
        `      <el-table-column label="${label}" width="110">`,
        `        <template #default="{ row }"><DictTag dict-type="${c.dictType}" :value="row.${prop}" /></template>`,
        `      </el-table-column>`,
      ].join('\n');
    }
    return `      <el-table-column prop="${prop}" label="${label}" min-width="120" show-overflow-tooltip />`;
  };

  const renderFormItem = (c: EffectiveColumnConfig) => {
    const prop = toCamel(c.columnName);
    const label = c.columnComment || prop;
    let control = `<el-input v-model="form.${prop}" placeholder="请输入${label}" />`;
    if (c.dictType) {
      control = `<DictSelect v-model="form.${prop}" dict-type="${c.dictType}" placeholder="请选择${label}" class="w-full" />`;
    } else if (c.htmlType === 'textarea') {
      control = `<el-input v-model="form.${prop}" type="textarea" :rows="3" placeholder="请输入${label}" />`;
    } else if (c.htmlType === 'switch') {
      control = `<el-switch v-model="form.${prop}" />`;
    } else if (c.htmlType === 'number') {
      control = `<el-input-number v-model="form.${prop}" class="w-full" />`;
    } else if (c.htmlType === 'datetime') {
      control = `<el-date-picker v-model="form.${prop}" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss.SSSZ" class="w-full" />`;
    }
    return [
      `        <el-form-item label="${label}" prop="${prop}">`,
      `          ${control}`,
      `        </el-form-item>`,
    ].join('\n');
  };

  const formDefaults = effectiveCreateCols
    .map((c) => {
      const prop = toCamel(c.columnName);
      if (c.tsType === 'number') return `  ${prop}: 0,`;
      if (c.tsType === 'boolean') return `  ${prop}: false,`;
      return `  ${prop}: '',`;
    })
    .join('\n');

  const queryDefaults = queryCols
    .map((c) => {
      const prop = toCamel(c.columnName);
      return c.tsType === 'string' ? `${prop}: ''` : `${prop}: undefined as ${c.tsType} | undefined`;
    })
    .join(', ');

  const vueCode = [
    `<template>`,
    `  <div class="bg-white dark:bg-slate-900 rounded-xl p-5 shadow-sm border border-slate-200/70 dark:border-slate-800">`,
    ...(queryCols.length > 0
      ? [
          `    <div class="flex flex-wrap items-center gap-2 mb-4">`,
          ...queryCols.map(renderSearchInput),
          `      <el-button type="primary" @click="handleSearch">查询</el-button>`,
          `      <el-button @click="handleReset">重置</el-button>`,
          `    </div>`,
        ]
      : []),
    `    <TableToolbar title="${table.tableComment || pascalName}管理" @refresh="fetchList">`,
    `      <el-button v-hasPermi="'${permPrefix}:create'" type="primary" @click="openCreate">新增</el-button>`,
    `    </TableToolbar>`,
    `    <el-table v-loading="loading" :data="list" border stripe${isTree ? ' row-key="id" default-expand-all' : ''}>`,
    `      <el-table-column prop="id" label="ID" width="80" />`,
    ...effectiveListCols.map(renderTableCol),
    `      <el-table-column label="操作" width="160" fixed="right">`,
    `        <template #default="{ row }">`,
    `          <el-button v-hasPermi="'${permPrefix}:update'" link type="primary" @click="openEdit(row)">编辑</el-button>`,
    `          <el-popconfirm title="确认删除该记录？" @confirm="handleDelete(row.id)">`,
    `            <template #reference>`,
    `              <el-button v-hasPermi="'${permPrefix}:delete'" link type="danger">删除</el-button>`,
    `            </template>`,
    `          </el-popconfirm>`,
    `        </template>`,
    `      </el-table-column>`,
    `    </el-table>`,
    ...(!isTree
      ? [`    <ProPagination v-model:page="query.pageNo" v-model:limit="query.pageSize" :total="total" @change="fetchList" />`]
      : []),
    '',
    `    <el-dialog v-model="dialogOpen" :title="form.id ? '编辑${table.tableComment || pascalName}' : '新增${table.tableComment || pascalName}'" width="560px">`,
    `      <el-form ref="formRef" :model="form" label-width="100px">`,
    ...effectiveCreateCols.map(renderFormItem),
    `      </el-form>`,
    `      <template #footer>`,
    `        <el-button @click="dialogOpen = false">取消</el-button>`,
    `        <el-button type="primary" :loading="submitting" @click="handleSubmit">保存</el-button>`,
    `      </template>`,
    `    </el-dialog>`,
    `  </div>`,
    `</template>`,
    '',
    `<script setup lang="ts">`,
    `import { onMounted, reactive, ref } from 'vue';`,
    `import { ElMessage, type FormInstance } from 'element-plus';`,
    `import {`,
    `  ${orvalDeleteFn},`,
    `  ${orvalPageFn},`,
    `  ${orvalCreateFn},`,
    `  ${orvalUpdateFn},`,
    `  unwrapApi,`,
    `} from '@/api';`,
    ...(hasDictSelect ? [`import DictSelect from '@/components/DictSelect.vue';`] : []),
    ...(hasDictTag ? [`import DictTag from '@/components/DictTag.vue';`] : []),
    ...(!isTree ? [`import ProPagination from '@/components/ProPagination.vue';`] : []),
    `import TableToolbar from '@/components/TableToolbar.vue';`,
    ...(!isTree ? [`import { useTable } from '@/hooks/useTable';`] : []),
    '',
    `defineOptions({ name: '${modulePascal}${pascalName}' });`,
    '',
    `// After mounting the backend route module, run \`pnpm --dir frontend gen:api\` to generate the Orval client`,
    ...(isTree
      ? [
          `const loading = ref(false);`,
          `const list = ref<Record<string, unknown>[]>([]);`,
          `const query = reactive({ ${queryDefaults} });`,
          `async function fetchList() {`,
          `  loading.value = true;`,
          `  try { list.value = await unwrapApi(${orvalPageFn}(query)); } finally { loading.value = false; }`,
          `}`,
          `function handleSearch() { void fetchList(); }`,
          `function handleReset() { Object.assign(query, { ${queryDefaults} }); void fetchList(); }`,
        ]
      : [
          `const { loading, list, total, query, fetchList, handleSearch, handleReset, afterDelete } = useTable(`,
          `  (params, signal) => unwrapApi(${orvalPageFn}(params, { signal })),`,
          `  { ${queryDefaults} }`,
          `);`,
        ]),
    '',
    `const dialogOpen = ref(false);`,
    `const submitting = ref(false);`,
    `const formRef = ref<FormInstance>();`,
    `const initialForm = () => ({\n  id: 0,\n${formDefaults}\n});`,
    `const form = reactive(initialForm());`,
    '',
    `function openCreate() { Object.assign(form, initialForm()); dialogOpen.value = true; }`,
    `function openEdit(row: Record<string, unknown>) { Object.assign(form, initialForm(), row); dialogOpen.value = true; }`,
    `async function handleSubmit() {`,
    `  submitting.value = true;`,
    `  try {`,
    `    if (form.id) {`,
    `      await unwrapApi(${orvalUpdateFn}(form));`,
    `      ElMessage.success('更新成功');`,
    `    } else {`,
    `      const { id: _id, ...payload } = form;`,
    `      await unwrapApi(${orvalCreateFn}(payload));`,
    `      ElMessage.success('创建成功');`,
    `    }`,
    `    dialogOpen.value = false;`,
    `    await fetchList();`,
    `  } finally { submitting.value = false; }`,
    `}`,
    `async function handleDelete(id: number) {`,
    `  await unwrapApi(${orvalDeleteFn}({ id }));`,
    `  ElMessage.success('删除成功');`,
    `  await ${isTree ? 'fetchList()' : 'afterDelete()'};`,
    `}`,
    `onMounted(fetchList);`,
    `</script>`,
  ].join('\n');

  // 4. React 19 + Ant Design v6 ProTable view
  const reactColumns = [
    `  { title: 'ID', dataIndex: 'id', width: 80, search: false },`,
    ...effectiveListCols.slice(0, 6).map((c) => {
      const prop = toCamel(c.columnName);
      const label = (c.columnComment || prop).replace(/'/g, "\\'");
      return `  { title: '${label}', dataIndex: '${prop}' },`;
    }),
  ];

  const reactCode = [
    `import { useRef, type FC } from 'react';`,
    `import { ProTable, type ActionType, type ProColumns } from '@ant-design/pro-components';`,
    `import { Button } from 'antd';`,
    `import { ${orvalPageFn}, unwrapApi } from '@/api';`,
    `import { AuthGuard } from '@/components/AuthGuard';`,
    '',
    `type ${pascalName}Record = Record<string, unknown> & { id: number };`,
    '',
    `const columns: ProColumns<${pascalName}Record>[] = [`,
    ...reactColumns,
    `];`,
    '',
    `// After mounting the backend route module, run \`pnpm --dir frontend-react gen:api\` to generate the Orval client`,
    `const ${pascalName}View: FC = () => {`,
    `  const actionRef = useRef<ActionType | undefined>(undefined);`,
    '',
    `  const openCreate = () => {`,
    `    /* open modal */`,
    `  };`,
    '',
    `  return (`,
    `    <ProTable<${pascalName}Record>`,
    `      actionRef={actionRef}`,
    `      rowKey="id"`,
    `      headerTitle="${table.tableComment || pascalName}管理"`,
    `      columns={columns}`,
    `      request={async (params) => {`,
    `        const page = await unwrapApi(`,
    `          ${orvalPageFn}({`,
    `            pageNo: params.current ?? 1,`,
    `            pageSize: params.pageSize ?? 10,`,
    `          })`,
    `        );`,
    `        return { data: page.list, total: page.total, success: true };`,
    `      }}`,
    `      toolBarRender={() => [`,
    `        <AuthGuard key="create" perm="${permPrefix}:create">`,
    `          <Button type="primary" onClick={openCreate}>`,
    `            新增`,
    `          </Button>`,
    `        </AuthGuard>,`,
    `      ]}`,
    `    />`,
    `  );`,
    `};`,
    '',
    `export default ${pascalName}View;`,
  ].join('\n');

  // 5. Menu & button permissions SQL
  const menuSql = [
    `-- Menu & button permissions for ${table.tableName} (${table.tableComment || pascalName})`,
    `WITH page_menu AS (`,
    `  INSERT INTO sys_menu (parent_id, name, permission, type, sort, path, component, icon, visible, keep_alive, status)`,
    `  VALUES (1, '${table.tableComment || pascalName}管理', '${permPrefix}:query', 2, 50, '/${moduleName}/${routePrefix}', '${moduleName}/${routePrefix}/index', 'Grid', true, true, 0)`,
    `  RETURNING id`,
    `)`,
    `INSERT INTO sys_menu (parent_id, name, permission, type, sort, path, component, icon, visible, keep_alive, status)`,
    `SELECT id, v.name, v.perm, 3, v.sort, '', '', '', true, true, 0`,
    `FROM page_menu,`,
    `  (VALUES`,
    `    ('新增', '${permPrefix}:create', 1),`,
    `    ('修改', '${permPrefix}:update', 2),`,
    `    ('删除', '${permPrefix}:delete', 3)`,
    `  ) AS v(name, perm, sort);`,
  ].join('\n');

  // 6. Integration guide
  const readmeCode = [
    `# ${table.tableComment || pascalName} (${table.tableName}) Integration Checklist`,
    '',
    `1. Export \`./schema\` in \`backend/src/framework/database/schema.ts\`.`,
    `2. Register \`{ name: '${moduleName}.${routePrefix}', prefix: '/admin-api/${moduleName}/${routePrefix}', plugin: ${varName}Routes }\` in \`backend/src/framework/module-loader.ts\`.`,
    `3. Run \`pnpm --dir backend db:generate && pnpm db:migrate\` if creating a new table, then apply \`sql/${table.tableName}_menu.sql\`.`,
    `4. Start backend and run \`pnpm --dir frontend gen:api && pnpm --dir frontend-react gen:api && pnpm verify\`.`,
  ].join('\n');

  return [
    { filename: `backend/src/modules/${moduleName}/${routePrefix}/schema.ts`, language: 'typescript', content: schemaCode },
    { filename: `backend/src/modules/${moduleName}/${routePrefix}/routes.ts`, language: 'typescript', content: routeCode },
    { filename: `frontend/src/views/${moduleName}/${routePrefix}/index.vue`, language: 'html', content: vueCode },
    { filename: `frontend-react/src/views/${moduleName}/${routePrefix}/index.tsx`, language: 'typescript', content: reactCode },
    { filename: `sql/${table.tableName}_menu.sql`, language: 'sql', content: menuSql },
    { filename: `README.codegen.md`, language: 'markdown', content: readmeCode },
  ];
}

async function resolveTableAndColumns(query: { tableId?: number; tableName?: string }): Promise<{
  table: EffectiveTableConfig;
  columns: EffectiveColumnConfig[];
}> {
  if (query.tableId) {
    const [row] = await db
      .select()
      .from(infraCodegenTable)
      .where(notDeletedWhere(infraCodegenTable, eq(infraCodegenTable.id, query.tableId)));
    if (!row) throw new BizError(404, '代码生成配置不存在', 404);
    const cols = await db
      .select()
      .from(infraCodegenColumn)
      .where(notDeletedWhere(infraCodegenColumn, eq(infraCodegenColumn.tableId, row.id)))
      .orderBy(asc(infraCodegenColumn.ordinalPosition), asc(infraCodegenColumn.id));
    return {
      table: {
        id: row.id,
        tableName: row.tableName,
        tableComment: row.tableComment,
        moduleName: row.moduleName,
        businessName: row.businessName,
        className: row.className,
        author: row.author,
        templateType: (TEMPLATE_TYPES.includes(row.templateType as TemplateType) ? row.templateType : 'crud') as TemplateType,
        isTenantScoped: row.isTenantScoped,
      },
      columns: cols.map((c) => ({
        columnName: c.columnName,
        columnComment: c.columnComment,
        dataType: c.dataType,
        tsType: c.tsType,
        maxLength: c.maxLength,
        nullable: c.nullable,
        primaryKey: c.primaryKey,
        ordinalPosition: c.ordinalPosition,
        htmlType: (HTML_TYPES.includes(c.htmlType as HtmlType) ? c.htmlType : 'input') as HtmlType,
        dictType: c.dictType,
        listOperation: c.listOperation,
        listOperationCondition: (QUERY_CONDITIONS.includes(c.listOperationCondition as QueryCondition)
          ? c.listOperationCondition
          : '=') as QueryCondition,
        listOperationResult: c.listOperationResult,
        createOperation: c.createOperation,
        updateOperation: c.updateOperation,
      })),
    };
  }

  if (!query.tableName) {
    throw new BizError(400, '请提供 tableId 或 tableName');
  }

  const [persisted] = await db
    .select({ id: infraCodegenTable.id })
    .from(infraCodegenTable)
    .where(notDeletedWhere(infraCodegenTable, eq(infraCodegenTable.tableName, query.tableName)));
  if (persisted) {
    return resolveTableAndColumns({ tableId: persisted.id });
  }

  const meta = await introspectTable(query.tableName);
  const table = buildDefaultTableConfig(query.tableName, meta.tableComment, meta.columns);
  const columns = meta.columns.map(buildDefaultColumnConfig);
  return { table, columns };
}

const tableItemSchema = z.object({
  id: z.number(),
  tableName: z.string(),
  tableComment: z.string(),
  moduleName: z.string(),
  businessName: z.string(),
  className: z.string(),
  author: z.string(),
  templateType: z.string(),
  isTenantScoped: z.boolean(),
  remark: z.string(),
  createTime: z.string(),
  updateTime: z.string(),
});

const columnItemSchema = z.object({
  id: z.number(),
  tableId: z.number(),
  columnName: z.string(),
  columnComment: z.string(),
  dataType: z.string(),
  tsType: z.string(),
  maxLength: z.number().nullable(),
  nullable: z.boolean(),
  primaryKey: z.boolean(),
  ordinalPosition: z.number(),
  htmlType: z.string(),
  dictType: z.string(),
  listOperation: z.boolean(),
  listOperationCondition: z.string(),
  listOperationResult: z.boolean(),
  createOperation: z.boolean(),
  updateOperation: z.boolean(),
});

export const codegenRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/tables',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:codegen:query')],
      schema: {
        tags: ['代码生成'],
        response: {
          200: okSchema(
            z.array(
              z.object({
                tableName: z.string(),
                columnCount: z.number(),
                tableComment: z.string(),
                imported: z.boolean(),
                tableId: z.number().nullable(),
              })
            )
          ),
        },
      },
    },
    async () => {
      const [res, importedRows] = await Promise.all([
        pool.query<{ table_name: string; column_count: string; table_comment: string | null }>(
          `SELECT
             t.table_name,
             COUNT(c.column_name)::text AS column_count,
             obj_description(pgc.oid, 'pg_class') AS table_comment
           FROM information_schema.tables t
           JOIN information_schema.columns c
             ON c.table_schema = t.table_schema AND c.table_name = t.table_name
           JOIN pg_class pgc ON pgc.relname = t.table_name
           JOIN pg_namespace pgn ON pgn.oid = pgc.relnamespace AND pgn.nspname = t.table_schema
           WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
           GROUP BY t.table_name, pgc.oid
           ORDER BY t.table_name`
        ),
        db
          .select({ id: infraCodegenTable.id, tableName: infraCodegenTable.tableName })
          .from(infraCodegenTable)
          .where(notDeletedWhere(infraCodegenTable)),
      ]);
      const importedMap = new Map(importedRows.map((r) => [r.tableName, r.id]));
      return ok(
        res.rows.map((r) => {
          const tableId = importedMap.get(r.table_name) ?? null;
          return {
            tableName: r.table_name,
            columnCount: Number(r.column_count),
            tableComment: r.table_comment ?? '',
            imported: tableId !== null,
            tableId,
          };
        })
      );
    }
  );

  app.get(
    '/page',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:codegen:query')],
      schema: {
        tags: ['代码生成'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          tableName: z.string().optional(),
          moduleName: z.string().optional(),
        }),
        response: { 200: pageSchema(tableItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, tableName, moduleName } = request.query;
      const whereClause = notDeletedWhere(
        infraCodegenTable,
        tableName ? ilike(infraCodegenTable.tableName, `%${escapeLike(tableName)}%`) : undefined,
        moduleName ? ilike(infraCodegenTable.moduleName, `%${escapeLike(moduleName)}%`) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(infraCodegenTable).where(whereClause);
      const rows = await db
        .select()
        .from(infraCodegenTable)
        .where(whereClause)
        .orderBy(desc(infraCodegenTable.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          tableName: r.tableName,
          tableComment: r.tableComment,
          moduleName: r.moduleName,
          businessName: r.businessName,
          className: r.className,
          author: r.author,
          templateType: r.templateType,
          isTenantScoped: r.isTenantScoped,
          remark: r.remark,
          createTime: toIso(r.createTime),
          updateTime: toIso(r.updateTime),
        })),
        total
      );
    }
  );

  app.get(
    '/detail',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:codegen:query')],
      schema: {
        tags: ['代码生成'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: {
          200: okSchema(
            z.object({
              table: tableItemSchema,
              columns: z.array(columnItemSchema),
            })
          ),
        },
      },
    },
    async (request) => {
      const [row] = await db
        .select()
        .from(infraCodegenTable)
        .where(notDeletedWhere(infraCodegenTable, eq(infraCodegenTable.id, request.query.id)));
      if (!row) throw new BizError(404, '代码生成配置不存在', 404);
      const cols = await db
        .select()
        .from(infraCodegenColumn)
        .where(notDeletedWhere(infraCodegenColumn, eq(infraCodegenColumn.tableId, row.id)))
        .orderBy(asc(infraCodegenColumn.ordinalPosition), asc(infraCodegenColumn.id));

      return ok({
        table: {
          id: row.id,
          tableName: row.tableName,
          tableComment: row.tableComment,
          moduleName: row.moduleName,
          businessName: row.businessName,
          className: row.className,
          author: row.author,
          templateType: row.templateType,
          isTenantScoped: row.isTenantScoped,
          remark: row.remark,
          createTime: toIso(row.createTime),
          updateTime: toIso(row.updateTime),
        },
        columns: cols.map((c) => ({
          id: c.id,
          tableId: c.tableId,
          columnName: c.columnName,
          columnComment: c.columnComment,
          dataType: c.dataType,
          tsType: c.tsType,
          maxLength: c.maxLength,
          nullable: c.nullable,
          primaryKey: c.primaryKey,
          ordinalPosition: c.ordinalPosition,
          htmlType: c.htmlType,
          dictType: c.dictType,
          listOperation: c.listOperation,
          listOperationCondition: c.listOperationCondition,
          listOperationResult: c.listOperationResult,
          createOperation: c.createOperation,
          updateOperation: c.updateOperation,
        })),
      });
    }
  );

  app.post(
    '/import',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:codegen:create')],
      schema: {
        tags: ['代码生成'],
        body: z.object({
          tableNames: z.array(z.string().regex(/^[a-zA-Z0-9_]+$/)).min(1).max(30),
        }),
        response: {
          200: okSchema(z.object({ importedIds: z.array(z.number()) })),
        },
      },
    },
    async (request) => {
      const uniqueNames = [...new Set(request.body.tableNames)];
      const existing = await db
        .select({ tableName: infraCodegenTable.tableName })
        .from(infraCodegenTable)
        .where(notDeletedWhere(infraCodegenTable, inArray(infraCodegenTable.tableName, uniqueNames)));
      const existingSet = new Set(existing.map((e) => e.tableName));
      const toImport = uniqueNames.filter((n) => !existingSet.has(n));

      const introspected = await Promise.all(
        toImport.map(async (name) => ({ name, meta: await introspectTable(name) }))
      );

      const importedIds: number[] = [];
      const auditFields = auditCreateFields();

      await db.transaction(async (tx) => {
        for (const { name, meta } of introspected) {
          const tableCfg = buildDefaultTableConfig(name, meta.tableComment, meta.columns);
          const [inserted] = await tx
            .insert(infraCodegenTable)
            .values({
              tableName: tableCfg.tableName,
              tableComment: tableCfg.tableComment,
              moduleName: tableCfg.moduleName,
              businessName: tableCfg.businessName,
              className: tableCfg.className,
              author: tableCfg.author,
              templateType: tableCfg.templateType,
              isTenantScoped: tableCfg.isTenantScoped,
              remark: '',
              ...auditFields,
            })
            .returning({ id: infraCodegenTable.id });

          const colRows = meta.columns.map((col) => {
            const cfg = buildDefaultColumnConfig(col);
            return {
              tableId: inserted.id,
              columnName: cfg.columnName,
              columnComment: cfg.columnComment,
              dataType: cfg.dataType,
              tsType: cfg.tsType,
              maxLength: cfg.maxLength,
              nullable: cfg.nullable,
              primaryKey: cfg.primaryKey,
              ordinalPosition: cfg.ordinalPosition,
              htmlType: cfg.htmlType,
              dictType: cfg.dictType,
              listOperation: cfg.listOperation,
              listOperationCondition: cfg.listOperationCondition,
              listOperationResult: cfg.listOperationResult,
              createOperation: cfg.createOperation,
              updateOperation: cfg.updateOperation,
              ...auditFields,
            };
          });
          if (colRows.length > 0) {
            await tx.insert(infraCodegenColumn).values(colRows);
          }
          importedIds.push(inserted.id);
        }
      });

      return ok({ importedIds });
    }
  );

  app.put(
    '/update',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:codegen:update')],
      schema: {
        tags: ['代码生成'],
        body: z.object({
          table: z.object({
            id: z.number().int().positive(),
            tableComment: z.string().max(255),
            moduleName: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
            businessName: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
            className: z.string().regex(/^[A-Z][a-zA-Z0-9]{0,63}$/),
            author: z.string().max(64).default('ruoyi'),
            templateType: z.enum(TEMPLATE_TYPES),
            isTenantScoped: z.boolean(),
            remark: z.string().max(500).default(''),
          }),
          columns: z.array(
            z.object({
              id: z.number().int().positive(),
              columnComment: z.string().max(255),
              tsType: z.enum(['string', 'number', 'boolean']),
              nullable: z.boolean(),
              htmlType: z.enum(HTML_TYPES),
              dictType: z.string().max(128).default(''),
              listOperation: z.boolean(),
              listOperationCondition: z.enum(QUERY_CONDITIONS),
              listOperationResult: z.boolean(),
              createOperation: z.boolean(),
              updateOperation: z.boolean(),
            })
          ),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { table, columns } = request.body;
      const updateAudit = auditUpdateFields();

      await db.transaction(async (tx) => {
        const updated = await tx
          .update(infraCodegenTable)
          .set({
            tableComment: table.tableComment,
            moduleName: table.moduleName,
            businessName: table.businessName,
            className: table.className,
            author: table.author,
            templateType: table.templateType,
            isTenantScoped: table.isTenantScoped,
            remark: table.remark,
            ...updateAudit,
          })
          .where(notDeletedWhere(infraCodegenTable, eq(infraCodegenTable.id, table.id)))
          .returning({ id: infraCodegenTable.id });
        if (updated.length === 0) {
          throw new BizError(404, '代码生成配置不存在', 404);
        }

        for (const col of columns) {
          await tx
            .update(infraCodegenColumn)
            .set({
              columnComment: col.columnComment,
              tsType: col.tsType,
              nullable: col.nullable,
              htmlType: col.htmlType,
              dictType: col.dictType,
              listOperation: col.listOperation,
              listOperationCondition: col.listOperationCondition,
              listOperationResult: col.listOperationResult,
              createOperation: col.createOperation,
              updateOperation: col.updateOperation,
              ...updateAudit,
            })
            .where(
              notDeletedWhere(
                infraCodegenColumn,
                eq(infraCodegenColumn.id, col.id),
                eq(infraCodegenColumn.tableId, table.id)
              )
            );
        }
      });

      return ok(true);
    }
  );

  app.post(
    '/sync',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:codegen:update')],
      schema: {
        tags: ['代码生成'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const [tableRow] = await db
        .select()
        .from(infraCodegenTable)
        .where(notDeletedWhere(infraCodegenTable, eq(infraCodegenTable.id, request.query.id)));
      if (!tableRow) throw new BizError(404, '代码生成配置不存在', 404);

      const meta = await introspectTable(tableRow.tableName);
      const existingCols = await db
        .select()
        .from(infraCodegenColumn)
        .where(notDeletedWhere(infraCodegenColumn, eq(infraCodegenColumn.tableId, tableRow.id)));
      const existingByName = new Map(existingCols.map((c) => [c.columnName, c]));
      const latestNames = new Set(meta.columns.map((c) => c.columnName));

      const createAudit = auditCreateFields();
      const updateAudit = auditUpdateFields();

      await db.transaction(async (tx) => {
        for (const col of meta.columns) {
          const prev = existingByName.get(col.columnName);
          if (prev) {
            await tx
              .update(infraCodegenColumn)
              .set({
                dataType: col.dataType,
                maxLength: col.maxLength,
                nullable: col.isNullable,
                primaryKey: col.primaryKey,
                ordinalPosition: col.ordinalPosition,
                ...updateAudit,
              })
              .where(eq(infraCodegenColumn.id, prev.id));
          } else {
            const cfg = buildDefaultColumnConfig(col);
            await tx.insert(infraCodegenColumn).values({
              tableId: tableRow.id,
              columnName: cfg.columnName,
              columnComment: cfg.columnComment,
              dataType: cfg.dataType,
              tsType: cfg.tsType,
              maxLength: cfg.maxLength,
              nullable: cfg.nullable,
              primaryKey: cfg.primaryKey,
              ordinalPosition: cfg.ordinalPosition,
              htmlType: cfg.htmlType,
              dictType: cfg.dictType,
              listOperation: cfg.listOperation,
              listOperationCondition: cfg.listOperationCondition,
              listOperationResult: cfg.listOperationResult,
              createOperation: cfg.createOperation,
              updateOperation: cfg.updateOperation,
              ...createAudit,
            });
          }
        }

        const removedIds = existingCols.filter((c) => !latestNames.has(c.columnName)).map((c) => c.id);
        if (removedIds.length > 0) {
          await tx
            .update(infraCodegenColumn)
            .set(softDeleteValues())
            .where(and(eq(infraCodegenColumn.tableId, tableRow.id), inArray(infraCodegenColumn.id, removedIds)));
        }
      });

      return ok(true);
    }
  );

  app.delete(
    '/delete',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:codegen:delete')],
      schema: {
        tags: ['代码生成'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const deleted = await db.transaction(async (tx) => {
        const res = await tx
          .update(infraCodegenTable)
          .set(softDeleteValues())
          .where(notDeletedWhere(infraCodegenTable, eq(infraCodegenTable.id, request.query.id)))
          .returning({ id: infraCodegenTable.id });
        if (res.length > 0) {
          await tx
            .update(infraCodegenColumn)
            .set(softDeleteValues())
            .where(notDeletedWhere(infraCodegenColumn, eq(infraCodegenColumn.tableId, request.query.id)));
        }
        return res;
      });
      if (deleted.length === 0) throw new BizError(404, '代码生成配置不存在', 404);
      return ok(true);
    }
  );

  app.get(
    '/preview',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:codegen:query')],
      schema: {
        tags: ['代码生成'],
        querystring: z.object({
          tableId: z.coerce.number().int().positive().optional(),
          tableName: z.string().regex(/^[a-zA-Z0-9_]+$/).optional(),
        }),
        response: {
          200: okSchema(
            z.object({
              tableId: z.number().nullable(),
              tableName: z.string(),
              columns: z.array(
                z.object({
                  columnName: z.string(),
                  columnComment: z.string(),
                  dataType: z.string(),
                  isNullable: z.boolean(),
                  maxLength: z.number().nullable(),
                })
              ),
              files: z.array(
                z.object({
                  filename: z.string(),
                  language: z.string(),
                  content: z.string(),
                })
              ),
            })
          ),
        },
      },
    },
    async (request) => {
      const { table, columns } = await resolveTableAndColumns(request.query);
      return ok({
        tableId: table.id,
        tableName: table.tableName,
        columns: columns.map((c) => ({
          columnName: c.columnName,
          columnComment: c.columnComment,
          dataType: c.dataType,
          isNullable: c.nullable,
          maxLength: c.maxLength,
        })),
        files: generateArtifacts(table, columns),
      });
    }
  );

  app.get(
    '/download',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:codegen:download')],
      schema: {
        tags: ['代码生成'],
        querystring: z.object({
          tableId: z.coerce.number().int().positive().optional(),
          tableName: z.string().regex(/^[a-zA-Z0-9_]+$/).optional(),
        }),
      },
    },
    async (request, reply) => {
      const { table, columns } = await resolveTableAndColumns(request.query);
      const files = generateArtifacts(table, columns);
      const zipBuf = createZipBuffer(files.map((f) => ({ filename: f.filename, content: f.content })));
      reply
        .header('Content-Type', 'application/zip')
        .header('Content-Disposition', `attachment; filename="${table.tableName}-codegen.zip"`)
        .header('Content-Length', String(zipBuf.length));
      return reply.send(zipBuf);
    }
  );
};
