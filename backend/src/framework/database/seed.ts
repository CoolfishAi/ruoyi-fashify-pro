import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { and, eq, inArray } from 'drizzle-orm';
import { db, pool } from './index';
import { sysDept } from '@/modules/system/dept/schema';
import { sysDictData, sysDictType } from '@/modules/system/dict/schema';
import { sysMenu } from '@/modules/system/menu/schema';
import { sysNotice } from '@/modules/system/notice/schema';
import { sysPost, sysUserPost } from '@/modules/system/post/schema';
import { sysRole, sysRoleMenu } from '@/modules/system/role/schema';
import { sysTenant, sysTenantPackage } from '@/modules/system/tenant/schema';
import { sysUser, sysUserRole } from '@/modules/system/user/schema';
import { infraConfig } from '@/modules/infra/config/schema';
import { infraJob } from '@/modules/infra/job/schema';
import { infraMsgChannel, infraMsgTemplate } from '@/modules/infra/message/schema';

const SEED_MENUS = [
  // Top directories
  { id: 1, parentId: 0, name: '系统管理', permission: '', type: 1, sort: 1, path: '/system', component: '', icon: 'Setting', visible: true, keepAlive: true, status: 0 },
  { id: 2, parentId: 0, name: '基础设施', permission: '', type: 1, sort: 2, path: '/infra', component: '', icon: 'Cpu', visible: true, keepAlive: true, status: 0 },

  // System menus
  { id: 10, parentId: 1, name: '用户管理', permission: 'system:user:query', type: 2, sort: 1, path: '/system/user', component: 'system/user/index', icon: 'User', visible: true, keepAlive: true, status: 0 },
  { id: 11, parentId: 1, name: '角色管理', permission: 'system:role:query', type: 2, sort: 2, path: '/system/role', component: 'system/role/index', icon: 'Avatar', visible: true, keepAlive: true, status: 0 },
  { id: 12, parentId: 1, name: '菜单管理', permission: 'system:menu:query', type: 2, sort: 3, path: '/system/menu', component: 'system/menu/index', icon: 'Menu', visible: true, keepAlive: true, status: 0 },
  { id: 13, parentId: 1, name: '部门管理', permission: 'system:dept:query', type: 2, sort: 4, path: '/system/dept', component: 'system/dept/index', icon: 'OfficeBuilding', visible: true, keepAlive: true, status: 0 },
  { id: 14, parentId: 1, name: '岗位管理', permission: 'system:post:query', type: 2, sort: 5, path: '/system/post', component: 'system/post/index', icon: 'Postcard', visible: true, keepAlive: true, status: 0 },
  { id: 15, parentId: 1, name: '字典管理', permission: 'system:dict:query', type: 2, sort: 6, path: '/system/dict', component: 'system/dict/index', icon: 'Collection', visible: true, keepAlive: true, status: 0 },
  { id: 16, parentId: 1, name: '租户管理', permission: 'system:tenant:query', type: 2, sort: 7, path: '/system/tenant', component: 'system/tenant/index', icon: 'Suitcase', visible: true, keepAlive: true, status: 0 },
  { id: 17, parentId: 1, name: '通知公告', permission: 'system:notice:query', type: 2, sort: 8, path: '/system/notice', component: 'system/notice/index', icon: 'Bell', visible: true, keepAlive: true, status: 0 },
  { id: 18, parentId: 1, name: '在线用户', permission: 'system:online:query', type: 2, sort: 9, path: '/system/online', component: 'system/online/index', icon: 'Connection', visible: true, keepAlive: true, status: 0 },

  // Infra menus
  { id: 20, parentId: 2, name: '参数配置', permission: 'infra:config:query', type: 2, sort: 1, path: '/infra/config', component: 'infra/config/index', icon: 'Tools', visible: true, keepAlive: true, status: 0 },
  { id: 21, parentId: 2, name: '审计日志', permission: 'infra:log:query', type: 2, sort: 2, path: '/infra/log', component: 'infra/log/index', icon: 'Document', visible: true, keepAlive: true, status: 0 },
  { id: 22, parentId: 2, name: '文件空间', permission: 'infra:file:query', type: 2, sort: 3, path: '/infra/file', component: 'infra/file/index', icon: 'FolderOpened', visible: true, keepAlive: true, status: 0 },
  { id: 23, parentId: 2, name: '定时任务', permission: 'infra:job:query', type: 2, sort: 4, path: '/infra/job', component: 'infra/job/index', icon: 'Timer', visible: true, keepAlive: true, status: 0 },
  { id: 24, parentId: 2, name: '代码生成', permission: 'infra:codegen:query', type: 2, sort: 5, path: '/infra/codegen', component: 'infra/codegen/index', icon: 'MagicStick', visible: true, keepAlive: true, status: 0 },
  { id: 25, parentId: 2, name: '系统监控', permission: 'infra:monitor:query', type: 2, sort: 6, path: '/infra/monitor', component: 'infra/monitor/index', icon: 'Monitor', visible: true, keepAlive: true, status: 0 },
  { id: 26, parentId: 2, name: '消息通道', permission: 'infra:message:query', type: 2, sort: 7, path: '/infra/message', component: 'infra/message/index', icon: 'Message', visible: true, keepAlive: true, status: 0 },

  // Button permissions
  { id: 101, parentId: 10, name: '用户新增', permission: 'system:user:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 102, parentId: 10, name: '用户修改', permission: 'system:user:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 103, parentId: 10, name: '用户删除', permission: 'system:user:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 104, parentId: 10, name: '用户导出', permission: 'system:user:export', type: 3, sort: 4, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 105, parentId: 10, name: '用户导入', permission: 'system:user:import', type: 3, sort: 5, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 111, parentId: 11, name: '角色新增', permission: 'system:role:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 112, parentId: 11, name: '角色修改', permission: 'system:role:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 113, parentId: 11, name: '角色删除', permission: 'system:role:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 121, parentId: 12, name: '菜单新增', permission: 'system:menu:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 122, parentId: 12, name: '菜单修改', permission: 'system:menu:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 123, parentId: 12, name: '菜单删除', permission: 'system:menu:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 131, parentId: 13, name: '部门新增', permission: 'system:dept:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 132, parentId: 13, name: '部门修改', permission: 'system:dept:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 133, parentId: 13, name: '部门删除', permission: 'system:dept:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 141, parentId: 14, name: '岗位新增', permission: 'system:post:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 142, parentId: 14, name: '岗位修改', permission: 'system:post:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 143, parentId: 14, name: '岗位删除', permission: 'system:post:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 151, parentId: 15, name: '字典新增', permission: 'system:dict:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 152, parentId: 15, name: '字典修改', permission: 'system:dict:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 153, parentId: 15, name: '字典删除', permission: 'system:dict:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 161, parentId: 16, name: '租户新增', permission: 'system:tenant:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 162, parentId: 16, name: '租户修改', permission: 'system:tenant:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 163, parentId: 16, name: '租户删除', permission: 'system:tenant:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 171, parentId: 17, name: '公告新增', permission: 'system:notice:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 172, parentId: 17, name: '公告修改', permission: 'system:notice:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 173, parentId: 17, name: '公告删除', permission: 'system:notice:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 181, parentId: 18, name: '强退用户', permission: 'system:online:delete', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 201, parentId: 20, name: '配置新增', permission: 'infra:config:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 202, parentId: 20, name: '配置修改', permission: 'infra:config:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 203, parentId: 20, name: '配置删除', permission: 'infra:config:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 211, parentId: 21, name: '日志导出', permission: 'infra:log:export', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 221, parentId: 22, name: '文件上传', permission: 'infra:file:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 222, parentId: 22, name: '文件删除', permission: 'infra:file:delete', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 231, parentId: 23, name: '任务新增', permission: 'infra:job:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 232, parentId: 23, name: '任务修改', permission: 'infra:job:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 233, parentId: 23, name: '任务删除', permission: 'infra:job:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 234, parentId: 23, name: '任务触发', permission: 'infra:job:trigger', type: 3, sort: 4, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 241, parentId: 24, name: '导入表配置', permission: 'infra:codegen:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 242, parentId: 24, name: '修改表配置', permission: 'infra:codegen:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 243, parentId: 24, name: '删除表配置', permission: 'infra:codegen:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 244, parentId: 24, name: '下载代码', permission: 'infra:codegen:download', type: 3, sort: 4, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 261, parentId: 26, name: '通道新增', permission: 'infra:message:create', type: 3, sort: 1, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 262, parentId: 26, name: '通道修改', permission: 'infra:message:update', type: 3, sort: 2, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 263, parentId: 26, name: '通道删除', permission: 'infra:message:delete', type: 3, sort: 3, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
  { id: 264, parentId: 26, name: '消息发送', permission: 'infra:message:send', type: 3, sort: 4, path: '', component: '', icon: '', visible: true, keepAlive: true, status: 0 },
];

async function seed() {
  console.log('Seeding initial RuoYi-Fastify-Pro data...');

  const platformOnlyMenuIds = new Set([12, 15, 16, 20, 23, 24, 25, 26]);
  const defaultPackageMenuIds = SEED_MENUS.filter(
    (m) => !platformOnlyMenuIds.has(m.id) && !platformOnlyMenuIds.has(m.parentId)
  ).map((m) => m.id);
  await db
    .insert(sysTenantPackage)
    .values({
      id: 1,
      name: '默认标准套餐',
      status: 0,
      menuIds: defaultPackageMenuIds,
      remark: '普通租户默认可用功能套餐',
    })
    .onConflictDoNothing();
  // Ensure existing default package 1 drops platform-only menu IDs on re-seed
  await db
    .update(sysTenantPackage)
    .set({ menuIds: defaultPackageMenuIds })
    .where(eq(sysTenantPackage.id, 1));

  await db
    .insert(sysTenant)
    .values({
      id: 1,
      name: '默认租户',
      packageId: 1,
      contactName: '平台管理员',
      contactMobile: '13800138000',
      domain: 'localhost',
      status: 0,
      accountCount: 999,
      expireTime: new Date('2099-12-31T23:59:59.000Z'),
      remark: '平台管理租户',
    })
    .onConflictDoNothing();

  await db
    .insert(sysDept)
    .values([
      { id: 1, parentId: 0, name: '总公司', sort: 1, leader: '管理员', phone: '13800138000', email: 'hq@ruoyi-fastify.dev', status: 0, tenantId: 1 },
      { id: 2, parentId: 1, name: '研发中心', sort: 1, leader: '技术负责人', phone: '13800138001', email: 'rd@ruoyi-fastify.dev', status: 0, tenantId: 1 },
      { id: 3, parentId: 1, name: '运营中心', sort: 2, leader: '运营负责人', phone: '13800138002', email: 'ops@ruoyi-fastify.dev', status: 0, tenantId: 1 },
    ])
    .onConflictDoNothing();

  await db
    .insert(sysPost)
    .values([
      { id: 1, code: 'ceo', name: '总经理', sort: 1, status: 0, remark: '管理岗位', tenantId: 1 },
      { id: 2, code: 'tech_lead', name: '技术总监', sort: 2, status: 0, remark: '研发管理', tenantId: 1 },
      { id: 3, code: 'engineer', name: '开发工程师', sort: 3, status: 0, remark: '研发岗位', tenantId: 1 },
    ])
    .onConflictDoNothing();

  await db
    .insert(sysRole)
    .values([
      { id: 1, name: '超级管理员', code: 'super_admin', sort: 1, status: 0, dataScope: 1, dataScopeDeptIds: [], remark: '平台全权角色', tenantId: 1 },
      { id: 2, name: '普通用户', code: 'common', sort: 2, status: 0, dataScope: 5, dataScopeDeptIds: [], remark: '仅查看本人数据', tenantId: 1 },
    ])
    .onConflictDoNothing();

  const passwordHash = await bcrypt.hash('admin123', 10);
  await db
    .insert(sysUser)
    .values({
      id: 1,
      username: 'admin',
      password: passwordHash,
      nickname: '超级管理员',
      deptId: 1,
      mobile: '13800138000',
      email: 'admin@ruoyi-fastify.dev',
      avatar: '',
      status: 0,
      remark: '初始平台管理员',
      tenantId: 1,
    })
    .onConflictDoNothing();

  await db
    .insert(sysUserRole)
    .values({ id: 1, userId: 1, roleId: 1, tenantId: 1 })
    .onConflictDoNothing();

  await db
    .insert(sysUserPost)
    .values({ id: 1, userId: 1, postId: 1, tenantId: 1 })
    .onConflictDoNothing();

  // Clean legacy pre-P0 seed menu rows (id 3,4,5) and orphan role bindings superseded by IDs 11..13
  const legacyMenus = await db
    .select({ id: sysMenu.id })
    .from(sysMenu)
    .where(and(inArray(sysMenu.id, [3, 4, 5]), eq(sysMenu.parentId, 1)));
  if (legacyMenus.length > 0) {
    const legacyIds = legacyMenus.map((m) => m.id);
    await db.delete(sysRoleMenu).where(inArray(sysRoleMenu.menuId, legacyIds));
    await db.delete(sysMenu).where(inArray(sysMenu.id, legacyIds));
  }

  // Upsert seeded menu tree cleanly so old 5-row dev DBs upgrade to full menus
  for (const menu of SEED_MENUS) {
    await db
      .insert(sysMenu)
      .values(menu)
      .onConflictDoUpdate({
        target: sysMenu.id,
        set: {
          parentId: menu.parentId,
          name: menu.name,
          permission: menu.permission,
          type: menu.type,
          sort: menu.sort,
          path: menu.path,
          component: menu.component,
          icon: menu.icon,
          visible: menu.visible,
          keepAlive: menu.keepAlive,
          status: menu.status,
          deleted: false,
        },
      });
  }

  await db
    .insert(sysRoleMenu)
    .values(
      SEED_MENUS.map((m) => ({
        roleId: 1,
        menuId: m.id,
        tenantId: 1,
      }))
    )
    .onConflictDoNothing({ target: [sysRoleMenu.tenantId, sysRoleMenu.roleId, sysRoleMenu.menuId] });

  await db
    .insert(sysDictType)
    .values([
      { id: 1, name: '通用状态', type: 'sys_common_status', status: 0, remark: '通用启停状态' },
      { id: 2, name: '菜单类型', type: 'sys_menu_type', status: 0, remark: '目录/菜单/按钮' },
      { id: 3, name: '公告类型', type: 'sys_notice_type', status: 0, remark: '通知/公告' },
      { id: 4, name: '数据权限', type: 'sys_data_scope', status: 0, remark: '角色数据范围' },
      { id: 5, name: '任务状态', type: 'infra_job_status', status: 0, remark: '定时任务启停' },
    ])
    .onConflictDoNothing();

  await db
    .insert(sysDictData)
    .values([
      { id: 1, dictType: 'sys_common_status', label: '正常', value: '0', colorType: 'success', sort: 1, status: 0 },
      { id: 2, dictType: 'sys_common_status', label: '停用', value: '1', colorType: 'danger', sort: 2, status: 0 },
      { id: 3, dictType: 'sys_menu_type', label: '目录', value: '1', colorType: 'primary', sort: 1, status: 0 },
      { id: 4, dictType: 'sys_menu_type', label: '菜单', value: '2', colorType: 'success', sort: 2, status: 0 },
      { id: 5, dictType: 'sys_menu_type', label: '按钮', value: '3', colorType: 'warning', sort: 3, status: 0 },
      { id: 6, dictType: 'sys_notice_type', label: '通知', value: '1', colorType: 'primary', sort: 1, status: 0 },
      { id: 7, dictType: 'sys_notice_type', label: '公告', value: '2', colorType: 'warning', sort: 2, status: 0 },
      { id: 8, dictType: 'sys_data_scope', label: '全部数据', value: '1', colorType: 'primary', sort: 1, status: 0 },
      { id: 9, dictType: 'sys_data_scope', label: '自定义部门', value: '2', colorType: 'warning', sort: 2, status: 0 },
      { id: 10, dictType: 'sys_data_scope', label: '本部门数据', value: '3', colorType: 'info', sort: 3, status: 0 },
      { id: 11, dictType: 'sys_data_scope', label: '本部门及下级', value: '4', colorType: 'success', sort: 4, status: 0 },
      { id: 12, dictType: 'sys_data_scope', label: '仅本人数据', value: '5', colorType: 'danger', sort: 5, status: 0 },
      { id: 13, dictType: 'infra_job_status', label: '运行中', value: '0', colorType: 'success', sort: 1, status: 0 },
      { id: 14, dictType: 'infra_job_status', label: '已暂停', value: '1', colorType: 'info', sort: 2, status: 0 },
    ])
    .onConflictDoNothing();

  await db
    .insert(infraConfig)
    .values([
      { category: 'account', name: '登录图形验证码开关', key: 'sys.account.captchaEnabled', value: 'false', visible: true, remark: 'true 开启登录数学图形验证码' },
      { category: 'ui', name: '系统标题', key: 'sys.ui.title', value: 'RuoYi-Fastify-Pro', visible: true, remark: '后台管理壳层标题' },
    ])
    .onConflictDoNothing();

  await db
    .insert(sysNotice)
    .values({
      id: 1,
      title: '欢迎使用 RuoYi-Fastify-Pro',
      type: 2,
      content: '已完成多租户 RBAC、Redis 会话、数据权限、文件空间、定时任务、SSE 实时通知与代码生成基线。',
      status: 0,
      tenantId: 1,
    })
    .onConflictDoNothing();

  await db
    .insert(infraJob)
    .values([
      { id: 1, name: '心跳演示任务', handlerName: 'demoHeartbeat', handlerParam: '{"source":"seed"}', cronExpression: '0 */30 * * * *', status: 1, remark: '默认暂停，可在页面手动触发或开启' },
      { id: 2, name: '清理过期操作日志', handlerName: 'cleanExpiredLogs', handlerParam: '{"retentionDays":30}', cronExpression: '0 0 3 * * *', status: 1, remark: '按保留天数清理历史日志' },
    ])
    .onConflictDoNothing();

  const [existingMockChannel] = await db
    .select({ id: infraMsgChannel.id })
    .from(infraMsgChannel)
    .where(and(eq(infraMsgChannel.code, 'mock_default'), eq(infraMsgChannel.deleted, false)))
    .limit(1);
  if (!existingMockChannel) {
    await db.insert(infraMsgChannel).values({
      code: 'mock_default',
      name: '默认模拟通道',
      channelType: 'webhook',
      provider: 'mock',
      configJson: '',
      status: 0,
      remark: '用于本地联调与模板渲染测试，不发送外部网络请求',
    });
  }

  const [existingWelcomeTpl] = await db
    .select({ id: infraMsgTemplate.id })
    .from(infraMsgTemplate)
    .where(and(eq(infraMsgTemplate.code, 'demo_welcome'), eq(infraMsgTemplate.deleted, false)))
    .limit(1);
  if (!existingWelcomeTpl) {
    await db.insert(infraMsgTemplate).values({
      code: 'demo_welcome',
      name: '欢迎通知模板',
      channelCode: 'mock_default',
      subject: '欢迎加入 ${appName}',
      content: '你好 ${username}，欢迎使用 ${appName} 企业级后台管理系统。',
      params: ['username', 'appName'],
      status: 0,
      remark: '默认示例消息模板',
    });
  }

  const seededTables = [
    'sys_tenant_package',
    'sys_tenant',
    'sys_dept',
    'sys_post',
    'sys_user_post',
    'sys_role',
    'sys_role_menu',
    'sys_user',
    'sys_user_role',
    'sys_menu',
    'sys_dict_type',
    'sys_dict_data',
    'sys_notice',
    'infra_job',
  ] as const;

  for (const table of seededTables) {
    await pool.query(
      `SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE((SELECT MAX(id) FROM "${table}"), 1), true)`
    );
  }

  console.log('Seed complete (default platform admin: tenant 1 / admin / admin123).');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
