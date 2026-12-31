import 'dotenv/config';
import { buildApp } from './app';

const host = process.env.HOST ?? '0.0.0.0';
const port = Number(process.env.PORT ?? 3000);

const app = await buildApp();

const shutdown = async (signal: string) => {
  app.log.info(`Received ${signal}, shutting down gracefully...`);
  try {
    await app.close();
    process.exit(0);
  } catch (err) {
    app.log.error(err, 'Error during shutdown');
    process.exit(1);
  }
};

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  app.log.error({ err: reason }, 'Unhandled promise rejection');
});
process.on('uncaughtException', (err) => {
  app.log.fatal({ err }, 'Uncaught exception');
  void shutdown('uncaughtException');
});

try {
  await app.listen({ host, port });
  app.log.info(`RuoYi-Fastify-Pro Backend running at http://${host}:${port} (Swagger: /docs)`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
