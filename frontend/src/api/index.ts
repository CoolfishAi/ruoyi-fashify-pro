export * from './generated/认证/认证';
export * from './generated/系统监控/系统监控';
export * from './generated/代码生成/代码生成';
export * from './generated/在线用户/在线用户';
export * from './generated/岗位管理/岗位管理';
export * from './generated/租户管理/租户管理';

export async function unwrapApi<T>(promise: Promise<{ data: T | null }>): Promise<T> {
  const res = await promise;
  if (res.data === null || res.data === undefined) {
    throw new Error('接口返回空数据');
  }
  return res.data;
}
