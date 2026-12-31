import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { pool } from '@/framework/database';
import { ok } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { okSchema } from '@/framework/response/schemas';
import { requirePermission, requirePlatformAdmin } from '@/framework/security/auth';

interface ColumnMeta {
  columnName: string;
  dataType: string;
  isNullable: boolean;
  maxLength: number | null;
}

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

const BASE_AUDIT_COLS = new Set(['id', 'creator', 'create_time', 'updater', 'update_time', 'deleted', 'tenant_id']);

function pgToDrizzle(col: ColumnMeta): string {
  const prop = toCamel(col.columnName);
  const notNull = col.isNullable ? '' : '.notNull()';
  if (col.dataType.includes('int')) return `  ${prop}: integer('${col.columnName}')${notNull},`;
  if (col.dataType === 'boolean') return `  ${prop}: boolean('${col.columnName}').default(false)${notNull},`;
  if (col.dataType.includes('timestamp')) return `  ${prop}: timestamp('${col.columnName}', { withTimezone: true })${notNull},`;
  if (col.dataType === 'text') return `  ${prop}: text('${col.columnName}').default('')${notNull},`;
  if (col.dataType === 'jsonb') return `  ${prop}: jsonb('${col.columnName}').default([])${notNull},`;
  const len = col.maxLength && col.maxLength > 0 ? col.maxLength : 128;
  return `  ${prop}: varchar('${col.columnName}', { length: ${len} }).default('')${notNull},`;
}

function pgToZod(col: ColumnMeta): string {
  const prop = toCamel(col.columnName);
  if (col.dataType.includes('int')) return `  ${prop}: z.number().int(),`;
  if (col.dataType === 'boolean') return `  ${prop}: z.boolean(),`;
  return `  ${prop}: z.string(),`;
}

function generateArtifacts(tableName: string, columns: ColumnMeta[]) {
  const varName = toCamel(tableName);
  const pascalName = toPascal(tableName);
  const routePrefix = toKebab(tableName.replace(/^(sys|infra|biz)_/, ''));
  const permPrefix = tableName.replace(/_/g, ':');
  const hasTenant = columns.some((c) => c.columnName === 'tenant_id');
  const bizCols = columns.filter((c) => !BASE_AUDIT_COLS.has(c.columnName));

  const schemaCode = [
    `import { boolean, integer, jsonb, pgTable, serial, text, timestamp, varchar } from 'drizzle-orm/pg-core';`,
    `import { ${hasTenant ? 'tenantColumns' : 'baseColumns'} } from '@/framework/database/base-columns';`,
    '',
    `export const ${varName} = pgTable('${tableName}', {`,
    `  id: serial('id').primaryKey(),`,
    ...bizCols.map(pgToDrizzle),
    `  ...${hasTenant ? 'tenantColumns' : 'baseColumns'},`,
    '});',
  ].join('\n');

  const hasTimestamp = bizCols.some((c) => c.dataType.includes('timestamp'));
  const schemaImports = hasTimestamp
    ? 'booleanOkSchema, idOkSchema, pageSchema, toIso'
    : 'booleanOkSchema, idOkSchema, pageSchema';
  const authImports = hasTenant ? 'requirePermission' : 'requirePermission, requirePlatformAdmin';
  const mutationGuard = (action: string) =>
    hasTenant
      ? `[requirePermission('${permPrefix}:${action}')]`
      : `[requirePlatformAdmin(), requirePermission('${permPrefix}:${action}')]`;

  const routeCode = [
    `import { count, desc, eq } from 'drizzle-orm';`,
    `import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';`,
    `import { z } from 'zod';`,
    ...(hasTenant ? [`import { getCurrentTenantId } from '@/framework/context/request-context';`] : []),
    `import { db } from '@/framework/database';`,
    `import { auditCreateFields, auditUpdateFields, ${hasTenant ? 'tenantWhere' : 'notDeletedWhere'}, softDeleteValues } from '@/framework/database/tenant-repository';`,
    `import { ok, pageResult } from '@/framework/response';`,
    `import { ${schemaImports} } from '@/framework/response/schemas';`,
    `import { ${authImports} } from '@/framework/security/auth';`,
    `import { ${varName} } from './schema';`,
    '',
    `const itemSchema = z.object({`,
    `  id: z.number(),`,
    ...bizCols.map(pgToZod),
    `});`,
    '',
    `export const ${varName}Routes: FastifyPluginAsyncZod = async (app) => {`,
    `  app.get('/page', {`,
    `    preHandler: [requirePermission('${permPrefix}:query')],`,
    `    schema: {`,
    `      tags: ['${pascalName}'],`,
    `      querystring: z.object({ pageNo: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(10) }),`,
    `      response: { 200: pageSchema(itemSchema) },`,
    `    },`,
    `  }, async (request) => {`,
    `    const { pageNo, pageSize } = request.query;`,
    `    const whereClause = ${hasTenant ? 'tenantWhere' : 'notDeletedWhere'}(${varName});`,
    `    const [{ total }] = await db.select({ total: count() }).from(${varName}).where(whereClause);`,
    `    const rows = await db.select().from(${varName}).where(whereClause).orderBy(desc(${varName}.id)).limit(pageSize).offset((pageNo - 1) * pageSize);`,
    `    return pageResult(rows.map((r) => ({ ...r${bizCols
      .filter((c) => c.dataType.includes('timestamp'))
      .map((c) => `, ${toCamel(c.columnName)}: toIso(r.${toCamel(c.columnName)})`)
      .join('')} })), total);`,
    `  });`,
    '',
    `  app.post('/create', {`,
    `    preHandler: ${mutationGuard('create')},`,
    `    schema: { tags: ['${pascalName}'], body: itemSchema.omit({ id: true }), response: { 200: idOkSchema } },`,
    `  }, async (request) => {`,
    `    const [created] = await db.insert(${varName}).values({ ...request.body, ${hasTenant ? 'tenantId: getCurrentTenantId(), ' : ''}...auditCreateFields() }).returning({ id: ${varName}.id });`,
    `    return ok({ id: created.id });`,
    `  });`,
    '',
    `  app.put('/update', {`,
    `    preHandler: ${mutationGuard('update')},`,
    `    schema: { tags: ['${pascalName}'], body: itemSchema, response: { 200: booleanOkSchema } },`,
    `  }, async (request) => {`,
    `    const { id, ...body } = request.body;`,
    `    await db.update(${varName}).set({ ...body, ...auditUpdateFields() }).where(${hasTenant ? 'tenantWhere' : 'notDeletedWhere'}(${varName}, eq(${varName}.id, id)));`,
    `    return ok(true);`,
    `  });`,
    '',
    `  app.delete('/delete', {`,
    `    preHandler: ${mutationGuard('delete')},`,
    `    schema: { tags: ['${pascalName}'], querystring: z.object({ id: z.coerce.number().int().positive() }), response: { 200: booleanOkSchema } },`,
    `  }, async (request) => {`,
    `    await db.update(${varName}).set(softDeleteValues()).where(${hasTenant ? 'tenantWhere' : 'notDeletedWhere'}(${varName}, eq(${varName}.id, request.query.id)));`,
    `    return ok(true);`,
    `  });`,
    `};`,
  ].join('\n');

  const vueCode = [
    `<template>`,
    `  <div class="bg-white dark:bg-slate-900 rounded-lg p-5 shadow-sm">`,
    `    <TableToolbar title="${pascalName} 管理" @refresh="fetchList">`,
    `      <el-button v-hasPermi="'${permPrefix}:create'" type="primary" @click="openCreate">新增</el-button>`,
    `    </TableToolbar>`,
    `    <el-table v-loading="loading" :data="list" border stripe>`,
    `      <el-table-column prop="id" label="ID" width="80" />`,
    ...bizCols.slice(0, 6).map((c) => `      <el-table-column prop="${toCamel(c.columnName)}" label="${toCamel(c.columnName)}" />`),
    `    </el-table>`,
    `    <ProPagination v-model:page="query.pageNo" v-model:limit="query.pageSize" :total="total" @change="fetchList" />`,
    `  </div>`,
    `</template>`,
    '',
    `<script setup lang="ts">`,
    `import { onMounted } from 'vue';`,
    `import ProPagination from '@/components/ProPagination.vue';`,
    `import TableToolbar from '@/components/TableToolbar.vue';`,
    `import { useTable } from '@/hooks/useTable';`,
    `import http, { type PageData } from '@/utils/request';`,
    '',
    `const { loading, list, total, query, fetchList } = useTable<Record<string, unknown>, Record<string, never>>(`,
    `  (params) => http.get<PageData<Record<string, unknown>>>('/biz/${routePrefix}/page', params),`,
    `  {}`,
    `);`,
    `function openCreate() { /* open dialog */ }`,
    `onMounted(fetchList);`,
    `</script>`,
  ].join('\n');

  const reactColumns = [
    `  { title: 'ID', dataIndex: 'id', width: 80, search: false },`,
    ...bizCols.slice(0, 6).map((c) => {
      const prop = toCamel(c.columnName);
      return `  { title: '${prop}', dataIndex: '${prop}' },`;
    }),
  ];

  const reactCode = [
    `import { useRef, type FC } from 'react';`,
    `import { ProTable, type ActionType, type ProColumns } from '@ant-design/pro-components';`,
    `import { Button } from 'antd';`,
    `import { getAdminApiBiz${pascalName}Page, unwrapApi } from '@/api';`,
    `import { AuthGuard } from '@/components/AuthGuard';`,
    '',
    `type ${pascalName}Record = Record<string, unknown> & { id: number };`,
    '',
    `const columns: ProColumns<${pascalName}Record>[] = [`,
    ...reactColumns,
    `];`,
    '',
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
    `      headerTitle="${pascalName} 管理"`,
    `      columns={columns}`,
    `      request={async (params) => {`,
    `        const page = await unwrapApi(`,
    `          getAdminApiBiz${pascalName}Page({`,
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

  const menuSql = [
    `-- Menu & button permissions for ${tableName}`,
    `INSERT INTO sys_menu (parent_id, name, permission, type, sort, path, component, icon, visible, keep_alive, status)`,
    `VALUES (1, '${pascalName}管理', '${permPrefix}:query', 2, 50, '/biz/${routePrefix}', 'biz/${routePrefix}/index', 'Grid', true, true, 0);`,
  ].join('\n');

  return [
    { filename: `backend/src/modules/biz/${routePrefix}/schema.ts`, language: 'typescript', content: schemaCode },
    { filename: `backend/src/modules/biz/${routePrefix}/routes.ts`, language: 'typescript', content: routeCode },
    { filename: `frontend/src/views/biz/${routePrefix}/index.vue`, language: 'html', content: vueCode },
    { filename: `frontend-react/src/views/biz/${routePrefix}/index.tsx`, language: 'typescript', content: reactCode },
    { filename: `sql/${tableName}_menu.sql`, language: 'sql', content: menuSql },
  ];
}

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
              })
            )
          ),
        },
      },
    },
    async () => {
      const res = await pool.query<{ table_name: string; column_count: string }>(
        `SELECT t.table_name, COUNT(c.column_name)::text AS column_count
         FROM information_schema.tables t
         JOIN information_schema.columns c
           ON c.table_schema = t.table_schema AND c.table_name = t.table_name
         WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
         GROUP BY t.table_name
         ORDER BY t.table_name`
      );
      return ok(
        res.rows.map((r) => ({
          tableName: r.table_name,
          columnCount: Number(r.column_count),
        }))
      );
    }
  );

  app.get(
    '/preview',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:codegen:query')],
      schema: {
        tags: ['代码生成'],
        querystring: z.object({
          tableName: z.string().regex(/^[a-zA-Z0-9_]+$/),
        }),
        response: {
          200: okSchema(
            z.object({
              tableName: z.string(),
              columns: z.array(
                z.object({
                  columnName: z.string(),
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
      const { tableName } = request.query;
      const res = await pool.query<{
        column_name: string;
        data_type: string;
        is_nullable: string;
        character_maximum_length: number | null;
      }>(
        `SELECT column_name, data_type, is_nullable, character_maximum_length
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1
         ORDER BY ordinal_position`,
        [tableName]
      );
      if (res.rows.length === 0) {
        throw new BizError(404, `数据表 ${tableName} 不存在`, 404);
      }

      const columns: ColumnMeta[] = res.rows.map((r) => ({
        columnName: r.column_name,
        dataType: r.data_type,
        isNullable: r.is_nullable === 'YES',
        maxLength: r.character_maximum_length,
      }));

      return ok({
        tableName,
        columns,
        files: generateArtifacts(tableName, columns),
      });
    }
  );
};
