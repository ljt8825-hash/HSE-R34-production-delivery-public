'use strict';
/**
 * WP-A 静态检查汇总：node --check（JS）+ bash -n（Shell），输出 JSON 证据。
 * 不连接 Docker、不连接生产。
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = 'F:/hse-production-acceleration-01/worktrees/candidate';
const gitBash = 'C:\\Program Files\\Git\\bin\\bash.exe';

const jsFiles = [
  'server/workers/outboxWorkerHealth.js',
  'server/scripts/outbox-worker-healthcheck.cjs',
  'server/workers/outboxWorkerRuntime.js',
  'server/routes/outboxAdmin.js',
  'server/scripts/run-outbox-worker.cjs',
  'server/__tests__/wp-a-worker-health.unit.test.js',
];

const shFiles = [
  'deploy/deploy.sh',
  'deploy/rollback.sh',
  'deploy/scripts/worker-health-gate.sh',
];

const results = { nodeCheck: [], bashCheck: [], passed: true };

for (const rel of jsFiles) {
  const res = spawnSync(process.execPath, ['--check', path.join(root, rel)], { encoding: 'utf8' });
  results.nodeCheck.push({ file: rel, exit: res.status, stderr: (res.stderr || '').trim().slice(0, 300) });
  if (res.status !== 0) results.passed = false;
}

for (const rel of shFiles) {
  const res = spawnSync(gitBash, ['-n', path.join(root, rel)], { encoding: 'utf8' });
  results.bashCheck.push({ file: rel, exit: res.status, stderr: (res.stderr || '').trim().slice(0, 300) });
  if (res.status !== 0) results.passed = false;
}

console.log(JSON.stringify(results, null, 2));
process.exit(results.passed ? 0 : 1);
