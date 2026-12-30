'use strict';
/**
 * WP-A 静态密钥扫描：确认改动源码不含硬编码口令/Token/连接串。输出 JSON 证据。
 * 仅扫描本轮改动的源码/脚本文件，不扫描测试夹具与证据目录。
 */
const fs = require('fs');
const path = require('path');

const root = 'F:/hse-production-acceleration-01/worktrees/candidate';
const files = [
  'server/workers/outboxWorkerHealth.js',
  'server/scripts/outbox-worker-healthcheck.cjs',
  'server/workers/outboxWorkerRuntime.js',
  'server/routes/outboxAdmin.js',
  'server/scripts/run-outbox-worker.cjs',
  'deploy/scripts/worker-health-gate.sh',
  'deploy/deploy.sh',
  'deploy/rollback.sh',
  'deploy/docker-compose.production.yml',
  'deploy/Dockerfile.backend',
];

// 硬编码秘密特征（排除从 env 读取的变量名引用）
const patterns = [
  /password\s*=\s*["'][^"']{6,}["']/i,
  /secret\s*=\s*["'][^"']{6,}["']/i,
  /app_secret\s*[:=]\s*["'][^"']+/i,
  /access_token\s*=\s*["'][^"']+/i,
  /Bearer\s+[A-Za-z0-9._-]{12,}/,
  /postgres:\/\/[^"'\s]+:[^"'\s]+@/,
];

const hits = [];
for (const rel of files) {
  const text = fs.readFileSync(path.join(root, rel), 'utf8');
  text.split(/\r?\n/).forEach((line, idx) => {
    for (const re of patterns) {
      if (re.test(line)) {
        hits.push({ file: rel, line: idx + 1, match: line.trim().slice(0, 120) });
      }
    }
  });
}

const result = { scannedFiles: files.length, hits, passed: hits.length === 0 };
console.log(JSON.stringify(result, null, 2));
process.exit(result.passed ? 0 : 1);
