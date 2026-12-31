import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];

function fail(category, message) {
  failures.push(`[${category}] ${message}`);
}

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripJsComments(source) {
  return source.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    (match, stringLiteral) => (stringLiteral ? stringLiteral : '')
  );
}

function existsRel(relPath) {
  return fs.existsSync(path.join(ROOT, relPath));
}

function walkFiles(relDir, predicate) {
  const results = [];
  const start = path.join(ROOT, relDir);
  if (!fs.existsSync(start)) return results;

  function visit(absDir) {
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      const absPath = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        visit(absPath);
      } else {
        const relPath = path.relative(ROOT, absPath).replaceAll('\\', '/');
        if (!predicate || predicate(relPath)) results.push(relPath);
      }
    }
  }

  visit(start);
  return results.sort();
}

function checkSchemaExports() {
  const schemaFiles = walkFiles('backend/src/modules', (p) => p.endsWith('/schema.ts'));
  const barrelPath = 'backend/src/framework/database/schema.ts';
  if (!existsRel(barrelPath)) {
    fail('schema', `Missing barrel file ${barrelPath}`);
    return;
  }

  const barrel = stripJsComments(readText(barrelPath));
  const exportedModules = new Set();
  for (const match of barrel.matchAll(/export\s+\*\s+from\s+['"]@\/(modules\/[^'"]+)['"]/g)) {
    exportedModules.add(`backend/src/${match[1]}.ts`);
  }

  for (const file of schemaFiles) {
    if (!exportedModules.has(file)) {
      fail('schema', `${file} is not re-exported in ${barrelPath}`);
    }
  }
  for (const exported of exportedModules) {
    if (!existsRel(exported)) {
      fail('schema', `${barrelPath} re-exports missing file ${exported}`);
    }
  }
}

function checkModuleLoader() {
  const routeFiles = walkFiles('backend/src/modules', (p) => p.endsWith('/routes.ts'));
  const loaderPath = 'backend/src/framework/module-loader.ts';
  if (!existsRel(loaderPath)) {
    fail('routes', `Missing module loader ${loaderPath}`);
    return;
  }

  const loader = stripJsComments(readText(loaderPath));
  const importedSymbols = new Map();
  for (const match of loader.matchAll(
    /import\s+\{\s*([A-Za-z0-9_]+)\s*\}\s+from\s+['"]@\/(modules\/[^'"]+)['"]/g
  )) {
    importedSymbols.set(`backend/src/${match[2]}.ts`, match[1]);
  }

  const modulesBlockMatch = loader.match(/export\s+const\s+APP_MODULES[\s\S]*?=\s*\[([\s\S]*?)\]\s*as\s+const/);
  const modulesBlock = modulesBlockMatch ? modulesBlockMatch[1] : '';

  for (const file of routeFiles) {
    const symbol = importedSymbols.get(file);
    if (!symbol) {
      fail('routes', `${file} is not imported in ${loaderPath}`);
      continue;
    }
    const registerPattern = new RegExp(`routes\\s*:\\s*${symbol}\\b`);
    if (!registerPattern.test(modulesBlock)) {
      fail('routes', `${file} (${symbol}) is imported in ${loaderPath} but not registered in APP_MODULES`);
    }
  }

  for (const file of importedSymbols.keys()) {
    if (!existsRel(file)) {
      fail('routes', `${loaderPath} imports missing route file ${file}`);
    }
  }

  // Verify every registered module name is documented in docs/architecture.md
  const archPath = 'docs/architecture.md';
  if (existsRel(archPath)) {
    const archDoc = readText(archPath);
    for (const match of modulesBlock.matchAll(/name\s*:\s*['"]([a-z0-9._-]+)['"]/g)) {
      const modName = match[1];
      if (!archDoc.includes(`\`${modName}\``)) {
        fail('docs', `${archPath} module registry table is missing APP_MODULES entry \`${modName}\``);
      }
    }
  }
}

function checkSeedSequencesAndMenus() {
  const seedPath = 'backend/src/framework/database/seed.ts';
  if (!existsRel(seedPath)) {
    fail('seed', `Missing seed file ${seedPath}`);
    return;
  }

  const schemaFiles = walkFiles('backend/src/modules', (p) => p.endsWith('/schema.ts'));
  const varToTable = new Map();
  const validTables = new Set();

  for (const file of schemaFiles) {
    const text = stripJsComments(readText(file));
    for (const match of text.matchAll(/export\s+const\s+([A-Za-z0-9_]+)\s*=\s*pgTable\s*\(\s*['"]([a-z0-9_]+)['"]/g)) {
      varToTable.set(match[1], match[2]);
      validTables.add(match[2]);
    }
  }

  const seed = stripJsComments(readText(seedPath));
  const seededMatch = seed.match(/const\s+seededTables\s*=\s*\[([\s\S]*?)\]/);
  if (!seededMatch) {
    fail('seed', `Could not find seededTables array in ${seedPath}`);
    return;
  }

  const seededTables = new Set();
  for (const match of seededMatch[1].matchAll(/['"]([a-z0-9_]+)['"]/g)) {
    seededTables.add(match[1]);
    if (!validTables.has(match[1])) {
      fail('seed', `seededTables in ${seedPath} contains unknown table "${match[1]}"`);
    }
  }

  // Collect const arrays whose elements declare explicit id: properties (e.g. SEED_MENUS)
  const arraysWithExplicitId = new Set();
  for (const match of seed.matchAll(/const\s+([A-Za-z0-9_]+)\s*=\s*\[([\s\S]*?)\];/g)) {
    if (/(?:^|[{,\s])id\s*:/.test(match[2])) {
      arraysWithExplicitId.add(match[1]);
    }
  }

  // Map loop variables like `for (const menu of SEED_MENUS)` to source array
  const loopVarWithExplicitId = new Set();
  for (const match of seed.matchAll(/for\s*\(\s*const\s+([A-Za-z0-9_]+)\s+of\s+([A-Za-z0-9_]+)\s*\)/g)) {
    if (arraysWithExplicitId.has(match[2])) {
      loopVarWithExplicitId.add(match[1]);
    }
  }

  // Match .insert(varName).values(...) terminated by .onConflictDoNothing(), .onConflictDoUpdate(...), or ;
  const insertRegex =
    /\.insert\(\s*([A-Za-z0-9_]+)\s*\)\s*\.values\(([\s\S]*?)\)\s*(?:\.onConflictDoNothing\(\)|\.onConflictDoUpdate\(|;)/g;
  for (const match of seed.matchAll(insertRegex)) {
    const varName = match[1];
    const valuesBlock = match[2].trim();
    const hasExplicitId =
      /(?:^|[{,\s])id\s*:/.test(valuesBlock) ||
      arraysWithExplicitId.has(valuesBlock) ||
      loopVarWithExplicitId.has(valuesBlock);
    if (!hasExplicitId) continue;

    const sqlTable = varToTable.get(varName);
    if (!sqlTable) {
      fail('seed', `${seedPath} inserts explicit id into unknown schema variable "${varName}"`);
      continue;
    }
    if (!seededTables.has(sqlTable)) {
      fail(
        'seed',
        `${seedPath} inserts explicit id into "${sqlTable}" (${varName}) without listing it in seededTables`
      );
    }
  }

  // Verify every seeded leaf menu (type: 2) component maps to existing Vue and React views
  const seedMenusMatch = seed.match(/const\s+SEED_MENUS\s*=\s*\[([\s\S]*?)\];/);
  if (seedMenusMatch) {
    for (const objMatch of seedMenusMatch[1].matchAll(/\{([^{}]+)\}/g)) {
      const obj = objMatch[1];
      const typeMatch = obj.match(/\btype\s*:\s*(\d+)/);
      const compMatch = obj.match(/\bcomponent\s*:\s*['"]([^'"]+)['"]/);
      if (typeMatch?.[1] === '2' && compMatch?.[1]) {
        const cleanComp = compMatch[1].replace(/^\/+/, '').replace(/\.(vue|tsx)$/, '');
        const vueViewRel = `frontend/src/views/${cleanComp}.vue`;
        if (!existsRel(vueViewRel)) {
          fail('seed', `SEED_MENUS component "${compMatch[1]}" is missing Vue frontend view ${vueViewRel}`);
        }
        const reactViewRel = `frontend-react/src/views/${cleanComp}.tsx`;
        if (!existsRel(reactViewRel)) {
          fail('seed', `SEED_MENUS component "${compMatch[1]}" is missing React frontend view ${reactViewRel}`);
        }
      }
    }
  }
}

function checkRedisKeysAndHardDeletes() {
  const constantsPath = 'backend/src/framework/security/constants.ts';
  const backendSrcFiles = walkFiles('backend/src', (p) => p.endsWith('.ts'));

  for (const file of backendSrcFiles) {
    if (file === constantsPath) continue;
    const content = stripJsComments(readText(file));
    if (/['"`]ruoyi:[a-z0-9_:*$-]*['"`]/i.test(content)) {
      fail('redis', `${file} hardcodes a "ruoyi:*" Redis key; define and import it via redisKeys in ${constantsPath}`);
    }
  }

  // Only join tables and append-only log retention cleanup may execute physical db.delete(...)
  const allowedHardDeleteTables = new Set([
    'sysUserRole',
    'sysUserPost',
    'sysRoleMenu',
    'infraOperateLog',
    'infraLoginLog',
    'infraJobLog',
    'infraMsgLog',
  ]);
  const moduleFiles = walkFiles('backend/src/modules', (p) => p.endsWith('.ts'));
  for (const file of moduleFiles) {
    const content = stripJsComments(readText(file));
    for (const match of content.matchAll(/\b(?:db|tx)\.delete\(\s*([A-Za-z0-9_]+)\s*\)/g)) {
      const tableVar = match[1];
      if (!allowedHardDeleteTables.has(tableVar)) {
        fail('soft-delete', `${file} calls physical delete(${tableVar}); use softDeleteValues() for entity tables`);
      }
    }
  }
}

function checkEnvExample() {
  const envExamplePath = 'backend/.env.example';
  if (!existsRel(envExamplePath)) {
    fail('env', `Missing ${envExamplePath}`);
    return;
  }
  const envExample = readText(envExamplePath);
  const documented = new Set();
  for (const match of envExample.matchAll(/^\s*#?\s*([A-Z][A-Z0-9_]*)\s*=/gm)) {
    documented.add(match[1]);
  }
  const ignoredVars = new Set(['NODE_ENV']);
  const backendSrcFiles = walkFiles('backend/src', (p) => p.endsWith('.ts'));
  for (const file of backendSrcFiles) {
    const content = stripJsComments(readText(file));
    for (const match of content.matchAll(/\bprocess\.env\.([A-Z][A-Z0-9_]*)\b/g)) {
      const varName = match[1];
      if (ignoredVars.has(varName)) continue;
      if (!documented.has(varName)) {
        fail('env', `${file} reads process.env.${varName}, which is not documented in ${envExamplePath}`);
      }
    }
  }
}

function checkDrizzleJournal() {
  const journalPath = 'backend/drizzle/meta/_journal.json';
  if (!existsRel(journalPath)) {
    fail('drizzle', `Missing Drizzle migration journal ${journalPath}`);
    return;
  }

  let journal;
  try {
    journal = JSON.parse(readText(journalPath));
  } catch (err) {
    fail('drizzle', `Invalid JSON in ${journalPath}: ${err.message}`);
    return;
  }

  const expectedSql = new Set();
  for (const entry of journal.entries ?? []) {
    const sqlRel = `backend/drizzle/${entry.tag}.sql`;
    expectedSql.add(sqlRel);
    if (!existsRel(sqlRel)) {
      fail('drizzle', `${journalPath} references missing SQL migration ${sqlRel}`);
    }
  }

  const actualSql = walkFiles('backend/drizzle', (p) => p.endsWith('.sql') && !p.includes('/meta/'));
  for (const sqlFile of actualSql) {
    if (!expectedSql.has(sqlFile)) {
      fail('drizzle', `Migration file ${sqlFile} is not tracked in ${journalPath}`);
    }
  }
}

function loadPackageScripts(pkgRelPath) {
  const pkg = JSON.parse(readText(pkgRelPath));
  return new Set(Object.keys(pkg.scripts ?? {}));
}

function resolveDocPath(docRelPath, token) {
  if (
    token.startsWith('backend/') ||
    token.startsWith('frontend/') ||
    token.startsWith('frontend-react/') ||
    token.startsWith('docs/') ||
    token.startsWith('scripts/') ||
    token.startsWith('.agents/') ||
    token.startsWith('.github/')
  ) {
    return token;
  }
  if (
    token.startsWith('src/') ||
    token.startsWith('tests/') ||
    token === 'orval.config.ts' ||
    token === 'playwright.config.ts' ||
    token === 'vite.config.ts' ||
    token === 'vitest.config.ts'
  ) {
    if (docRelPath.startsWith('backend/')) return `backend/${token}`;
    if (docRelPath.startsWith('frontend-react/')) return `frontend-react/${token}`;
    if (docRelPath.startsWith('frontend/')) return `frontend/${token}`;
  }
  if (token.startsWith('modules/')) {
    return `backend/src/${token}`;
  }
  const rootFiles = new Set([
    'AGENTS.md',
    'CLAUDE.md',
    'README.md',
    'package.json',
    'eslint.config.mjs',
    'docker-compose.yml',
    'docker-compose.prod.yml',
    'docker-compose.monitor.yml',
    'deploy.sh',
    'backup-pg.sh',
  ]);
  if (rootFiles.has(token)) return token;
  return null;
}

function isIgnorablePathToken(token) {
  return (
    token.includes('<') ||
    token.includes('>') ||
    token.includes('*') ||
    token.includes('...') ||
    token.includes('${') ||
    token.includes(' ') ||
    token.includes('http://') ||
    token.includes('https://') ||
    token.startsWith('/admin-api') ||
    token.startsWith('/health') ||
    token.startsWith('/docs') ||
    token.startsWith('/metrics') ||
    token.startsWith('/login') ||
    token.startsWith('/dashboard') ||
    token.endsWith('.env') ||
    token.includes('/dist/') ||
    token.startsWith('dist/') ||
    token.includes('src/api/generated') ||
    token.includes('node_modules') ||
    token === 'backend/uploads' ||
    token.startsWith('backend/uploads/') ||
    token.includes('.auth/')
  );
}

function checkDocsAndSkills() {
  const rootScripts = loadPackageScripts('package.json');
  const backendScripts = loadPackageScripts('backend/package.json');
  const frontendScripts = loadPackageScripts('frontend/package.json');
  const frontendReactScripts = loadPackageScripts('frontend-react/package.json');
  const pnpmBuiltins = new Set(['install', 'add', 'remove', 'exec', 'dlx', 'up', 'update', 'run', 'test', 'start']);

  const skillFiles = walkFiles('.agents/skills', (p) => p.endsWith('/SKILL.md'));
  if (skillFiles.length === 0) {
    fail('skills', 'No project skills found under .agents/skills/*/SKILL.md');
  }

  for (const skillFile of skillFiles) {
    const content = readText(skillFile);
    const fm = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fm) {
      fail('skills', `${skillFile} is missing YAML frontmatter`);
    } else {
      if (!/^name:\s*\S+/m.test(fm[1])) fail('skills', `${skillFile} frontmatter missing name`);
      if (!/^description:\s*\S+/m.test(fm[1])) fail('skills', `${skillFile} frontmatter missing description`);
    }
  }

  const docFiles = [
    'AGENTS.md',
    'backend/AGENTS.md',
    'frontend/AGENTS.md',
    'frontend-react/AGENTS.md',
    'CLAUDE.md',
    'README.md',
    'docs/architecture.md',
    '.github/pull_request_template.md',
    ...skillFiles,
  ].filter((p) => existsRel(p));

  for (const docFile of docFiles) {
    const lines = readText(docFile).split(/\r?\n/);

    if (docFile === 'CLAUDE.md') {
      lines.forEach((line, idx) => {
        for (const match of line.matchAll(/@([A-Za-z0-9_./-]+\.md)\b/g)) {
          if (!existsRel(match[1])) {
            fail('docs', `${docFile}:${idx + 1} references missing file @${match[1]}`);
          }
        }
      });
    }

    lines.forEach((line, idx) => {
      const lineNum = idx + 1;
      for (const match of line.matchAll(/`([^`]+)`/g)) {
        const raw = match[1].trim();
        if (!raw) continue;

        const pnpmDirMatch = raw.match(/^pnpm\s+--dir\s+(backend|frontend-react|frontend)\s+([a-zA-Z0-9:_-]+)/);
        if (pnpmDirMatch) {
          const [, pkgDir, scriptName] = pnpmDirMatch;
          const allowed =
            pkgDir === 'backend'
              ? backendScripts
              : pkgDir === 'frontend-react'
                ? frontendReactScripts
                : frontendScripts;
          if (!pnpmBuiltins.has(scriptName) && !allowed.has(scriptName)) {
            fail('docs', `${docFile}:${lineNum} references unknown ${pkgDir} script "${scriptName}" in \`${raw}\``);
          }
          continue;
        }

        const pnpmRootMatch = raw.match(/^pnpm\s+([a-zA-Z0-9:_-]+)$/);
        if (pnpmRootMatch) {
          const scriptName = pnpmRootMatch[1];
          if (!pnpmBuiltins.has(scriptName) && !rootScripts.has(scriptName)) {
            fail('docs', `${docFile}:${lineNum} references unknown root script "${scriptName}" in \`${raw}\``);
          }
          continue;
        }

        if (isIgnorablePathToken(raw)) continue;
        const cleanToken = raw.replace(/#L\d+(?:-L\d+)?$/, '').replace(/\/$/, '');
        const resolved = resolveDocPath(docFile, cleanToken);
        if (resolved && !existsRel(resolved)) {
          fail('docs', `${docFile}:${lineNum} references missing path \`${raw}\` (resolved to ${resolved})`);
        }
      }
    });
  }
}

checkSchemaExports();
checkModuleLoader();
checkSeedSequencesAndMenus();
checkRedisKeysAndHardDeletes();
checkEnvExample();
checkDrizzleJournal();
checkDocsAndSkills();

if (failures.length > 0) {
  console.error(`check:repo failed with ${failures.length} issue(s):`);
  for (const item of failures) {
    console.error(`  - ${item}`);
  }
  process.exit(1);
}

console.log(
  'check:repo passed: schemas, module-loader, seed sequences/views, Redis keys, soft-delete, drizzle journal, and AI docs/skills are in sync.'
);
