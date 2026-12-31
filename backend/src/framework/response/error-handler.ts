import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { fail } from './index';

export class BizError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly statusCode = 200
  ) {
    super(message);
    this.name = 'BizError';
  }
}

interface PgErrorShape {
  code?: string;
  constraint?: string;
  cause?: PgErrorShape;
}

function extractPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const err = error as PgErrorShape;
  return err.code ?? err.cause?.code;
}

export function globalErrorHandler(
  error: FastifyError | BizError | ZodError,
  request: FastifyRequest,
  reply: FastifyReply
) {
  if (error instanceof BizError) {
    request.bizErrorCode = error.code;
    return reply.status(error.statusCode).send(fail(error.code, error.message));
  }
  if (error instanceof ZodError) {
    const first = error.issues[0];
    const msg = first ? `${first.path.join('.')}: ${first.message}` : '请求参数校验失败';
    return reply.status(400).send(fail(400, msg));
  }
  if ('validation' in error && error.validation) {
    return reply.status(400).send(fail(400, error.message || '请求参数校验失败'));
  }

  const pgCode = extractPgErrorCode(error);
  if (pgCode === '23505') {
    return reply.status(409).send(fail(409, '数据已存在，请检查唯一字段'));
  }
  if (pgCode === '23503') {
    return reply.status(400).send(fail(400, '关联数据不存在或仍被引用'));
  }
  if (pgCode === '22P02' || pgCode === '22003') {
    return reply.status(400).send(fail(400, '请求参数格式或数值范围无效'));
  }

  if (error.statusCode === 401) return reply.status(401).send(fail(401, '未登录或登录已过期'));
  if (error.statusCode === 403) return reply.status(403).send(fail(403, '无权限访问该资源'));
  if (error.statusCode === 429) return reply.status(429).send(fail(429, '请求过于频繁，请稍后再试'));

  request.log.error(error);
  return reply.status(error.statusCode ?? 500).send(fail(500, '服务器内部错误'));
}
