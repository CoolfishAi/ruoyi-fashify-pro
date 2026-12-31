import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { performance } from 'node:perf_hooks';

function parseArg(name, fallback) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((arg) => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const baseUrl = parseArg('url', process.env.BENCH_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const runs = Math.max(1, Number(parseArg('runs', '5')));
const durationSec = Math.max(1, Number(parseArg('duration', '3')));
const warmupSec = Math.max(0, Number(parseArg('warmup', '1')));
const concurrency = Math.max(1, Number(parseArg('concurrency', '20')));
const username = parseArg('username', 'admin');
const password = parseArg('password', 'admin123');
const tenantId = parseArg('tenant', '1');
const metricsToken = process.env.METRICS_TOKEN || '';

const parsedBase = new URL(baseUrl);
const transport = parsedBase.protocol === 'https:' ? https : http;
const agent = new transport.Agent({ keepAlive: true, maxSockets: concurrency * 2 });

function requestOnce({ path, method = 'GET', headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const req = transport.request(
      {
        protocol: parsedBase.protocol,
        hostname: parsedBase.hostname,
        port: parsedBase.port,
        path,
        method,
        headers,
        agent,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const latencyMs = performance.now() - start;
          resolve({
            statusCode: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
            latencyMs,
          });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function readServerMetrics() {
  try {
    const headers = metricsToken ? { Authorization: `Bearer ${metricsToken}` } : {};
    const res = await requestOnce({ path: '/metrics', headers });
    if (res.statusCode !== 200) return null;
    const cpuMatch = /^process_cpu_seconds_total\s+([0-9.eE+-]+)/m.exec(res.body);
    const lagMatch = /^nodejs_eventloop_lag_p99_seconds\s+([0-9.eE+-]+)/m.exec(res.body);
    const rssMatch = /^process_resident_memory_bytes\s+([0-9.eE+-]+)/m.exec(res.body);
    return {
      cpuSeconds: cpuMatch ? Number(cpuMatch[1]) : null,
      eventLoopLagP99Ms: lagMatch ? Number(lagMatch[1]) * 1000 : null,
      rssMb: rssMatch ? Number(rssMatch[1]) / 1024 / 1024 : null,
    };
  } catch {
    return null;
  }
}

async function runPhase({ path, headers, durationMs, validate }) {
  const latencies = [];
  let okCount = 0;
  let errorCount = 0;
  const startedAt = performance.now();
  const stopAt = startedAt + durationMs;

  const worker = async () => {
    while (performance.now() < stopAt) {
      try {
        const res = await requestOnce({ path, headers });
        if (res.statusCode === 200 && validate(res.body)) {
          okCount++;
          latencies.push(res.latencyMs);
        } else {
          errorCount++;
        }
      } catch {
        errorCount++;
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedSec = (performance.now() - startedAt) / 1000;
  latencies.sort((a, b) => a - b);

  return {
    okCount,
    errorCount,
    rps: okCount / elapsedSec,
    p50Ms: percentile(latencies, 0.5),
    p95Ms: percentile(latencies, 0.95),
    p99Ms: percentile(latencies, 0.99),
    elapsedSec,
  };
}

async function main() {
  console.log(
    `Benchmark target=${baseUrl} runs=${runs} duration=${durationSec}s warmup=${warmupSec}s concurrency=${concurrency} hostCpus=${os.cpus().length} node=${process.version}`
  );

  const loginPayload = JSON.stringify({ username, password });
  const loginRes = await requestOnce({
    path: '/admin-api/system/auth/login',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': String(Buffer.byteLength(loginPayload)),
      'tenant-id': tenantId,
    },
    body: loginPayload,
  });
  if (loginRes.statusCode !== 200) {
    throw new Error(`Login failed with HTTP ${loginRes.statusCode}: ${loginRes.body}`);
  }
  const loginJson = JSON.parse(loginRes.body);
  if (loginJson.code !== 0 || !loginJson.data?.accessToken) {
    throw new Error(`Login rejected: ${loginRes.body}`);
  }

  const authHeaders = {
    Authorization: `Bearer ${loginJson.data.accessToken}`,
    'tenant-id': tenantId,
  };

  const targets = [
    {
      name: 'GET /health',
      path: '/health',
      headers: {},
      validate: (body) => {
        const j = JSON.parse(body);
        return j.status === 'ok';
      },
    },
    {
      name: 'GET /admin-api/system/dept/list',
      path: '/admin-api/system/dept/list',
      headers: authHeaders,
      validate: (body) => {
        const j = JSON.parse(body);
        return j.code === 0 && Array.isArray(j.data);
      },
    },
    {
      name: 'GET /admin-api/system/user/page',
      path: '/admin-api/system/user/page?pageNo=1&pageSize=10',
      headers: authHeaders,
      validate: (body) => {
        const j = JSON.parse(body);
        return j.code === 0 && typeof j.data?.total === 'number';
      },
    },
    {
      name: 'GET /admin-api/system/auth/get-permission-info',
      path: '/admin-api/system/auth/get-permission-info',
      headers: authHeaders,
      validate: (body) => {
        const j = JSON.parse(body);
        return j.code === 0 && Array.isArray(j.data?.menus);
      },
    },
  ];

  let totalErrors = 0;

  for (const target of targets) {
    if (warmupSec > 0) {
      await runPhase({
        path: target.path,
        headers: target.headers,
        durationMs: warmupSec * 1000,
        validate: target.validate,
      });
    }

    const beforeMetrics = await readServerMetrics();
    const runResults = [];
    for (let i = 0; i < runs; i++) {
      runResults.push(
        await runPhase({
          path: target.path,
          headers: target.headers,
          durationMs: durationSec * 1000,
          validate: target.validate,
        })
      );
    }
    const afterMetrics = await readServerMetrics();

    const rpsList = runResults.map((r) => r.rps);
    const totalOk = runResults.reduce((acc, r) => acc + r.okCount, 0);
    const targetErrors = runResults.reduce((acc, r) => acc + r.errorCount, 0);
    const totalElapsed = runResults.reduce((acc, r) => acc + r.elapsedSec, 0);
    totalErrors += targetErrors;

    const cpuShare =
      beforeMetrics?.cpuSeconds != null && afterMetrics?.cpuSeconds != null && totalElapsed > 0
        ? ((afterMetrics.cpuSeconds - beforeMetrics.cpuSeconds) / totalElapsed) * 100
        : null;

    const summary = {
      endpoint: target.name,
      runs,
      totalOk,
      errors: targetErrors,
      medianRps: Math.round(median(rpsList)),
      rpsRange: `${Math.round(Math.min(...rpsList))}-${Math.round(Math.max(...rpsList))}`,
      p50Ms: Number(median(runResults.map((r) => r.p50Ms)).toFixed(2)),
      p95Ms: Number(median(runResults.map((r) => r.p95Ms)).toFixed(2)),
      p99Ms: Number(median(runResults.map((r) => r.p99Ms)).toFixed(2)),
      serverCpuPct: cpuShare != null ? Number(cpuShare.toFixed(1)) : null,
      eventLoopLagP99Ms:
        afterMetrics?.eventLoopLagP99Ms != null ? Number(afterMetrics.eventLoopLagP99Ms.toFixed(2)) : null,
      serverRssMb: afterMetrics?.rssMb != null ? Number(afterMetrics.rssMb.toFixed(1)) : null,
    };
    console.log(JSON.stringify(summary));
  }

  agent.destroy();
  if (totalErrors > 0) {
    console.error(`Benchmark failed: ${totalErrors} non-200 or invalid responses`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  agent.destroy();
  process.exit(1);
});
