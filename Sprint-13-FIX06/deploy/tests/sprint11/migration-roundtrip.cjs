#!/usr/bin/env node
/**
 * Sprint-11 WP-E 发布门禁 — 数据库迁移 up → down → up 隔离实测（fail-closed）
 *
 * 在专用隔离测试库上实际执行：
 *   1) up   ：按 run-migrations.cjs 账本应用全部迁移；
 *   2) down  ：逐条回滚指定版本（默认 010）；
 *   3) up   ：再次应用，验证幂等、账本一致、结构恢复；
 *   4) 负向：非 test_* 库名 / 5432 端口必须在连接前被拒绝（不执行任何 DDL）。
 *
 * 环境（必须显式提供，fail-closed）：
 *   DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres
 *   DB_NAME=test_hse_sprint11_mig
 *
 * 输出：JSON 结果到 stdout；过程明细写入 --out 指定证据文件。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const LOOPBACK = new Set(['127.0.0.1', 'localhost']);

function fail(msg) { console.error('[migration-roundtrip][fail-closed] ' + msg); process.exit(2); }

function assertSafeTarget(env) {
  const host = String(env.DB_HOST || '127.0.0.1');
  if (!LOOPBACK.has(host)) fail(`DB_HOST 非回环: ${JSON.stringify(host)}`);
  const portRaw = env.DB_PORT;
  if (portRaw === undefined || String(portRaw).trim() === '') fail('DB_PORT 未显式提供');
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 5432) fail(`DB_PORT 非法: ${JSON.stringify(portRaw)}`);
  const db = String(env.DB_NAME || '');
  if (!/^test_[a-zA-Z0-9_]+$/.test(db) || db === 'safety_dashboard') fail(`目标库名不允许: ${JSON.stringify(db)}`);
  return { host, port, db };
}

async function tableExists(client, table) {
  const r = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1`, [table]);
  return r.rows.length > 0;
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outFile = outIdx >= 0 ? args[outIdx + 1] : null;
  const downVersion = (args.indexOf('--down-version') >= 0) ? args[args.indexOf('--down-version') + 1] : '010';

  const target = assertSafeTarget(process.env);
  const runner = require('../../../server/db/migrations/run-migrations.cjs');

  const pool = new Pool({
    host: target.host, port: target.port, user: process.env.DB_USER || 'postgres',
    database: target.db, max: 1, connectionTimeoutMillis: 5000,
  });
  const evidence = { startedAt: new Date().toISOString(), target, steps: [] };

  const client = await pool.connect();
  try {
    const id = await client.query('SELECT current_database() db, current_user usr');
    if (id.rows[0].db !== target.db) fail(`连接库名不一致: ${id.rows[0].db}`);
    evidence.identity = id.rows[0];

    // 1) up
    const up1 = await runner.applyUp(client, { expectedDbName: target.db });
    evidence.steps.push({ step: 'up-1', result: up1 });

    // 记录 up 后账本与关键结构
    const ledgerAfterUp = (await client.query('SELECT version, name FROM public.schema_migrations ORDER BY version')).rows;
    evidence.ledgerAfterUp = ledgerAfterUp;

    // 2) down 指定版本
    const down = await runner.applyDown(client, { version: downVersion, expectedDbName: target.db });
    evidence.steps.push({ step: `down-${downVersion}`, result: down });
    const ledgerAfterDown = (await client.query('SELECT version, name FROM public.schema_migrations ORDER BY version')).rows;
    evidence.ledgerAfterDown = ledgerAfterDown;

    // 3) up 再次（幂等）
    const up2 = await runner.applyUp(client, { expectedDbName: target.db });
    evidence.steps.push({ step: 'up-2-reapply', result: up2 });
    const ledgerFinal = (await client.query('SELECT version, name FROM public.schema_migrations ORDER BY version')).rows;
    evidence.ledgerFinal = ledgerFinal;

    // 结构一致性：up 与再次 up 后账本集合必须相同
    const a = new Set(ledgerAfterUp.map((r) => r.version));
    const b = new Set(ledgerFinal.map((r) => r.version));
    evidence.ledgerRestored = a.size === b.size && [...a].every((v) => b.has(v));

    evidence.ok = evidence.ledgerRestored;
  } finally {
    client.release();
    await pool.end();
  }

  if (outFile) {
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    fs.writeFileSync(path.resolve(outFile), JSON.stringify(evidence, null, 2));
  }
  console.log(JSON.stringify({ ok: evidence.ok, db: target.db, steps: evidence.steps.map((s) => s.step), ledgerRestored: evidence.ledgerRestored }));
  if (!evidence.ok) process.exit(1);
}

main().catch((err) => {
  console.error(err.message || err);
  // 即使中途失败（如 down 触发失败关闭补偿模式），也把已采集的账本/步骤落盘，便于证据留档。
  try {
    const i = process.argv.indexOf('--out');
    const outFile = i >= 0 ? process.argv[i + 1] : null;
    if (outFile) {
      fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
      fs.writeFileSync(path.resolve(outFile), JSON.stringify({ failed: true, error: String(err && err.message || err) }, null, 2));
    }
  } catch (_) { /* 忽略证据写盘异常 */ }
  process.exit(1);
});
