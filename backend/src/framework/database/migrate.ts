import 'dotenv/config';
import path from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from './index';

async function runMigrate() {
  console.log('⏳ 开始执行 Drizzle 数据库迁移...');
  await migrate(db, { migrationsFolder: path.resolve(process.cwd(), 'drizzle') });
  console.log('✅ 数据库迁移完成');
}

runMigrate()
  .catch((err) => {
    console.error('❌ 数据库迁移失败:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
