import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { codegenRoutes } from '@/modules/infra/codegen/routes';
import { configRoutes } from '@/modules/infra/config/routes';
import { fileRoutes } from '@/modules/infra/file/routes';
import { jobRoutes } from '@/modules/infra/job/routes';
import { logRoutes } from '@/modules/infra/log/routes';
import { messageRoutes } from '@/modules/infra/message/routes';
import { monitorRoutes } from '@/modules/infra/monitor/routes';
import { authRoutes } from '@/modules/system/auth/routes';
import { deptRoutes } from '@/modules/system/dept/routes';
import { dictRoutes } from '@/modules/system/dict/routes';
import { menuRoutes } from '@/modules/system/menu/routes';
import { noticeRoutes } from '@/modules/system/notice/routes';
import { notifyRoutes } from '@/modules/system/notify/routes';
import { onlineRoutes } from '@/modules/system/online/routes';
import { postRoutes } from '@/modules/system/post/routes';
import { roleRoutes } from '@/modules/system/role/routes';
import { tenantRoutes } from '@/modules/system/tenant/routes';
import { userRoutes } from '@/modules/system/user/routes';

export interface AppModuleDefinition {
  readonly name: string;
  readonly prefix: string;
  readonly routes: FastifyPluginAsyncZod;
}

export const APP_MODULES: readonly AppModuleDefinition[] = [
  { name: 'system.auth', prefix: '/admin-api/system/auth', routes: authRoutes },
  { name: 'system.user', prefix: '/admin-api/system/user', routes: userRoutes },
  { name: 'system.role', prefix: '/admin-api/system/role', routes: roleRoutes },
  { name: 'system.menu', prefix: '/admin-api/system/menu', routes: menuRoutes },
  { name: 'system.dept', prefix: '/admin-api/system/dept', routes: deptRoutes },
  { name: 'system.post', prefix: '/admin-api/system/post', routes: postRoutes },
  { name: 'system.dict', prefix: '/admin-api/system/dict', routes: dictRoutes },
  { name: 'system.tenant', prefix: '/admin-api/system/tenant', routes: tenantRoutes },
  { name: 'system.notice', prefix: '/admin-api/system/notice', routes: noticeRoutes },
  { name: 'system.notify', prefix: '/admin-api/system/notify', routes: notifyRoutes },
  { name: 'system.online', prefix: '/admin-api/system/online', routes: onlineRoutes },
  { name: 'infra.config', prefix: '/admin-api/infra/config', routes: configRoutes },
  { name: 'infra.log', prefix: '/admin-api/infra/log', routes: logRoutes },
  { name: 'infra.file', prefix: '/admin-api/infra/file', routes: fileRoutes },
  { name: 'infra.job', prefix: '/admin-api/infra/job', routes: jobRoutes },
  { name: 'infra.monitor', prefix: '/admin-api/infra/monitor', routes: monitorRoutes },
  { name: 'infra.codegen', prefix: '/admin-api/infra/codegen', routes: codegenRoutes },
  { name: 'infra.message', prefix: '/admin-api/infra/message', routes: messageRoutes },
] as const;
