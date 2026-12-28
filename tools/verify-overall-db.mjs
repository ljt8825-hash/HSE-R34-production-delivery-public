#!/usr/bin/env node
/**
 * Read-only DB snapshot for HSE-DESKTOP-OVERALL-RUNNABLE-VERSION-01 (E line).
 * Refuses to run unless DB_NAME is exactly `safety_dashboard_dev`.
 *
 * Usage:
 *   DB_NAME=safety_dashboard_dev DB_HOST=... DB_USER=... DB_PASSWORD=... \
 *     NODE_PATH=<repo>/server/node_modules node tools/verify-overall-db.mjs [output-json]
 * Optional HSE_DB_ENV_FILE=<path> loads KEY=VALUE pairs first (dev .env only).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const envFile = process.env.HSE_DB_ENV_FILE;
if (envFile) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    // 显式传入的环境变量优先（尤其是 DB_NAME），文件只补充缺失键。
    if (m && !m[2].startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

if (process.env.DB_NAME !== 'safety_dashboard_dev') {
  console.error(`DB_GUARD_FAIL: DB_NAME=${process.env.DB_NAME || '(unset)'}; expected safety_dashboard_dev`);
  process.exit(2);
}

// pg 只安装在 server/ 下；从 server 的解析路径加载，避免要求调用方预先设置 NODE_PATH。
const serverRequire = createRequire(path.resolve(process.cwd(), 'server', 'package.json'));
const { Client } = serverRequire('pg');
const client = new Client({
  host: process.env.DB_HOST || '127.0.0.1',
  port: +process.env.DB_PORT || 5432,
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

const tables = [
  'hazards',
  'hazard_record',
  'hazard_versions',
  'sys_operation_log',
  'inspection_plan',
  'inspection_record',
  'hse_inspection_plans',
  'hse_inspection_executions',
  'training_plans',
  'training_record',
  'training_records',
  'accidents',
  'accident_investigations',
  'accident_rectifications',
  'risk_level_records',
  'risk_versions',
  'risk_hazard_links',
  'grid_inspection_records',
  'users',
  'employee',
];

const output = process.argv[2] || 'db-snapshot.json';
const report = { checkedAt: new Date().toISOString(), dbName: process.env.DB_NAME, counts: {}, problems: [] };

try {
  await client.connect();
  const current = await client.query('select current_database() as db');
  report.currentDatabase = current.rows[0].db;
  if (report.currentDatabase !== 'safety_dashboard_dev') throw new Error('current_database() guard failed');
  for (const table of tables) {
    try {
      const r = await client.query(`select count(*)::int as n from ${table}`);
      report.counts[table] = r.rows[0].n;
    } catch (e) {
      report.counts[table] = null;
      report.problems.push(`${table}: ${e.message}`);
    }
  }
} catch (e) {
  report.problems.push(`fatal: ${e.message}`);
} finally {
  await client.end().catch(() => {});
}

fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
process.exit(report.problems.length ? 1 : 0);
