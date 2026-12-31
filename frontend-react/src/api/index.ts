export * from './generated/认证/认证';
export * from './generated/个人中心/个人中心';
export * from './generated/用户管理/用户管理';
export * from './generated/角色管理/角色管理';
export * from './generated/菜单管理/菜单管理';
export * from './generated/部门管理/部门管理';
export * from './generated/岗位管理/岗位管理';
export * from './generated/字典管理/字典管理';
export * from './generated/租户管理/租户管理';
export * from './generated/租户套餐/租户套餐';
export * from './generated/通知公告/通知公告';
export * from './generated/站内通知/站内通知';
export * from './generated/在线用户/在线用户';
export * from './generated/参数配置/参数配置';
export * from './generated/审计日志/审计日志';
export * from './generated/文件空间/文件空间';
export * from './generated/定时任务/定时任务';
export * from './generated/系统监控/系统监控';
export * from './generated/代码生成/代码生成';
export * from './generated/消息通道/消息通道';
export { BizApiError } from '@/utils/request';

export async function unwrapApi<T>(promise: Promise<{ data: T | null }>): Promise<T> {
  const res = await promise;
  if (res.data === null || res.data === undefined) {
    throw new Error('接口返回空数据');
  }
  return res.data;
}
