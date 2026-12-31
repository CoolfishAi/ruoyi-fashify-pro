import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify from 'fastify';
import metricsPlugin from 'fastify-metrics';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import Redis from 'ioredis';
import { registerOperateLogHook } from '@/framework/audit/operate-log-hook';
import { requestContext } from '@/framework/context/request-context';
import { pool } from '@/framework/database';
import { APP_MODULES } from '@/framework/module-loader';
import { globalErrorHandler } from '@/framework/response/error-handler';
import { sseManager } from '@/framework/sse/sse-manager';
import { jobScheduler } from '@/modules/infra/job/scheduler';

declare module 'fastify' {
  interface FastifyInstance {
    redis: Redis;
  }
}

declare module '@fastify/jwt' {
  interface JWT {
    refresh: JWT;
  }
}

const DEV_FALLBACK_ACCESS = 'ruoyi_fastify_access_secret_dev_change_me_2026';
const DEV_FALLBACK_REFRESH = 'ruoyi_fastify_refresh_secret_dev_change_me_2026';

function resolveJwtSecrets() {
  const isProd = process.env.NODE_ENV === 'production';
  const accessSecret = process.env.JWT_ACCESS_SECRET ?? (isProd ? '' : DEV_FALLBACK_ACCESS);
  const refreshSecret = process.env.JWT_REFRESH_SECRET ?? (isProd ? '' : DEV_FALLBACK_REFRESH);
  if (isProd && (accessSecret.length < 16 || refreshSecret.length < 16 || accessSecret === refreshSecret)) {
    throw new Error('Production requires distinct JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (>= 16 chars)');
  }
  return { accessSecret, refreshSecret };
}

export function resolveTrustProxy(
  raw: string | undefined
): boolean | string | string[] | ((address: string, hop: number) => boolean) {
  const trimmed = raw?.trim();
  if (!trimmed) return (_address: string, hop: number) => hop < 1;
  const lower = trimmed.toLowerCase();
  if (lower === 'false' || lower === '0') return false;
  if (lower === 'true') return true;
  if (/^\d+$/.test(trimmed)) {
    const maxHops = Number(trimmed);
    return (_address: string, hop: number) => hop < maxHops;
  }
  const parts = trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length <= 1 ? (parts[0] ?? false) : parts;
}

export async function buildApp() {
  const isTest = process.env.NODE_ENV === 'test';
  const isDev = process.env.NODE_ENV === 'development';
  const { accessSecret, refreshSecret } = resolveJwtSecrets();

  const trustProxy = resolveTrustProxy(process.env.TRUST_PROXY);

  const app = Fastify({
    trustProxy,
    logger: isTest
      ? false
      : {
          level: process.env.LOG_LEVEL ?? 'info',
          transport: isDev
            ? { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss Z', ignore: 'pid,hostname' } }
            : undefined,
        },
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(globalErrorHandler);

  const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379', {
    maxRetriesPerRequest: 3,
  });
  app.decorate('redis', redis);

  if (!isTest) {
    sseManager.attachPubSub(redis);
  }

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: (process.env.CORS_ORIGIN ?? 'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5179,http://127.0.0.1:5174,http://localhost:5174,http://127.0.0.1:5180').split(','),
    credentials: true,
  });
  await app.register(multipart, {
    limits: { fileSize: 20 * 1024 * 1024, files: 5 },
  });
  const isProd = process.env.NODE_ENV === 'production';
  const parsedRateLimit = Number(process.env.RATE_LIMIT_MAX);
  const rateLimitMax =
    Number.isInteger(parsedRateLimit) && parsedRateLimit >= 1
      ? parsedRateLimit
      : isProd
        ? 200
        : 2000;
  await app.register(rateLimit, {
    max: rateLimitMax,
    timeWindow: '1 minute',
    redis,
  });
  await app.register(jwt, { secret: accessSecret });
  await app.register(jwt, { secret: refreshSecret, namespace: 'refresh' });

  const metricsToken = process.env.METRICS_TOKEN;
  if (metricsToken) {
    app.addHook('onRequest', async (request, reply) => {
      const pathname = request.url.split('?')[0];
      if (pathname === '/metrics' && request.headers.authorization !== `Bearer ${metricsToken}`) {
        return reply.status(401).send({ code: 401, data: null, msg: 'Unauthorized metrics access' });
      }
    });
  }
  await app.register(metricsPlugin, {
    endpoint: '/metrics',
    defaultMetrics: { enabled: !isTest },
  });

  const enableDocs = process.env.ENABLE_DOCS === 'true' || process.env.NODE_ENV !== 'production';
  if (enableDocs) {
    await app.register(swagger, {
      openapi: {
        info: { title: 'RuoYi-Fastify-Pro API', version: '2.0.0' },
        components: {
          securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
        },
      },
      transform: jsonSchemaTransform,
    });
    await app.register(swaggerUi, { routePrefix: '/docs' });
  }

  app.addHook('onRequest', (request, _reply, done) => {
    const headerTenant = Number(request.headers['tenant-id'] ?? 1);
    const validTenantId =
      Number.isInteger(headerTenant) && headerTenant >= 1 && headerTenant <= 2_147_483_647
        ? headerTenant
        : 1;
    requestContext.run(
      {
        requestId: request.id,
        tenantId: validTenantId,
      },
      done
    );
  });

  registerOperateLogHook(app);

  app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

  for (const mod of APP_MODULES) {
    await app.register(mod.routes, { prefix: mod.prefix });
  }

  await jobScheduler.start(redis);

  app.addHook('onClose', async () => {
    await jobScheduler.stopAll();
    await sseManager.closeAll();
    await redis.quit().catch(() => {});
    if (!isTest) {
      await pool.end().catch(() => {});
    }
  });

  return app;
}
