#!/usr/bin/env node
'use strict';
/**
 * E 线隔离 PG 库账本只读核查（test_gl_accel02_e）。
 * 仅连接独立唯一隔离库，只读 public.schema_migrations；不触碰其他库/生产。
 * 复用候选仓库 healthLedgerService 的只读读取与兼容判定逻辑。
 */
const path = require('path');
const REPO = 'F:\\hse-production-acceleration-02\\worktrees\\go-live-acceleration-02';
const { Pool } = require(path.join(REPO, 'server', 'node_modules', 'pg'));
const ledgerService = require(path.join(REPO, 'server', 'services', 'healthLedgerService.js'));

(async () => {
  const pool = new Pool({
    host: '127.0.0.1',
    port: 55437,
    user: 'postgres',
    database: 'test_gl_accel02_e',
    max: 2,
    connectionTimeoutMillis: 5000,
  });
  const started = Date.now();
  const ledger = await ledgerService.readLedger(pool);
  const compatibility = ledgerService.checkLedgerCompatibility(ledger);
  const decision = ledgerService.resolveHealthDecision({ dbConnected: true, ledger, opts: { strict: true } });
  const result = {
    tool: 'goLive02-ledger-readonly-check',
    checkedAt: new Date().toISOString(),
    database: 'test_gl_accel02_e',
    dbHost: '127.0.0.1:55437',
    ledger,
    compatibility,
    strictDecision: { status: decision.status, httpCode: decision.httpCode, strict: decision.strict },
    elapsedMs: Date.now() - started,
  };
  console.log(JSON.stringify(result, null, 2));
  await pool.end();
})().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String((err && err.message) || err) }));
  process.exit(1);
});
