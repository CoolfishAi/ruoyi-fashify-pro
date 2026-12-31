export const PLATFORM_TENANT_ID = 1;
export const SUPER_ADMIN_ROLE_CODE = 'super_admin';

export const DATA_SCOPE = {
  ALL: 1,
  CUSTOM: 2,
  DEPT: 3,
  DEPT_AND_CHILD: 4,
  SELF: 5,
} as const;

export type DataScopeValue = (typeof DATA_SCOPE)[keyof typeof DATA_SCOPE];

export const redisKeys = {
  session: (jti: string) => `ruoyi:session:${jti}`,
  sessionPattern: () => 'ruoyi:session:*',
  userSessions: (tenantId: number, userId: number) => `ruoyi:user_sessions:${tenantId}:${userId}`,
  userRefreshTokens: (tenantId: number, userId: number) => `ruoyi:user_refresh:${tenantId}:${userId}`,
  tenantUsers: (tenantId: number) => `ruoyi:tenant_users:${tenantId}`,
  blacklist: (jti: string) => `ruoyi:blacklist:${jti}`,
  refresh: (jti: string) => `ruoyi:refresh:${jti}`,
  permCache: (tenantId: number, userId: number) => `ruoyi:perm:${tenantId}:${userId}`,
  permTenantPattern: (tenantId: number) => `ruoyi:perm:${tenantId}:*`,
  permAllPattern: () => 'ruoyi:perm:*',
  deptTree: (tenantId: number) => `ruoyi:dept:${tenantId}`,
  tenantDomain: (host: string) => `ruoyi:tenant_domain:${host}`,
  tenantDomainPattern: () => 'ruoyi:tenant_domain:*',
  dictCache: (dictType: string) => `ruoyi:dict:${dictType}`,
  dictPattern: () => 'ruoyi:dict:*',
  loginFail: (tenantId: number, username: string) => `ruoyi:login_fail:${tenantId}:${username}`,
  captcha: (id: string) => `ruoyi:captcha:${id}`,
  totpSetup: (userId: number) => `ruoyi:totp_setup:${userId}`,
  totpUsed: (userId: number, step: number) => `ruoyi:totp_used:${userId}:${step}`,
  sseTicket: (ticket: string) => `ruoyi:sse_ticket:${ticket}`,
  jobLock: (jobId: number) => `ruoyi:job_lock:${jobId}`,
  jobTick: (jobId: number, tickSec: number) => `ruoyi:job_tick:${jobId}:${tickSec}`,
  jobSyncChannel: () => 'ruoyi:channel:job_sync',
  notifyChannel: () => 'ruoyi:channel:notify',
} as const;
