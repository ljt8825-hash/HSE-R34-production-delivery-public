#!/usr/bin/env node
/**
 * Sprint-12 WP-B 候选迁移链 up → 幂等 → down → up 隔离实测（fail-closed）
 *
 * 有序候选链（server/sql/pending-approval）：
 *   up 01: 20261229_sprint12_schema_drift.sql
 *   up 02: 20261229_sprint12_schema_drift_02_assessment_tables.sql
 *   down 02: rollback/20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql
 *   down 01: rollback/20261229_sprint12_schema_drift_rollback.sql
 *
 * 在专用隔离测试库上实际执行并核验：
 *   1) up 01→02；2) 结构核验；3) 再次 up 01→02（幂等）；
 *   4) down 02→01，核验结构撤回；5) 再次 up 01→02，核验恢复（roundtrip 闭环）。
 *
 * 环境（必须显式提供，fail-closed）：
 *   DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_sprint12_mig_v2
 *
 * 用法：
 *   node deploy/tests/sprint12/wp-b-migration-roundtrip.cjs --phase roundtrip --out <evidence.json>
 *   可选 --phase up-only / --phase down-only
 *
 * 输出：JSON 结果到 stdout；过程明细写入 --out 指定证据文件。
 */
'use strict';

const fs = require('fs');
const path = require('path');
// deploy/tests 下无独立 node_modules，pg 显式解析到 server/node_modules（junction）。
const SERVER_NODE_MODULES = path.join(__dirname, '..', '..', '..', 'server', 'node_modules');
const { Pool } = require(path.join(SERVER_NODE_MODULES, 'pg'));

const LOOPBACK = new Set(['127.0.0.1', 'localhost']);
const PA = path.join(__dirname, '..', '..', '..', 'server', 'sql', 'pending-approval');

const UP_FILES = [
  path.join(PA, '20261229_sprint12_schema_drift.sql'),
  path.join(PA, '20261229_sprint12_schema_drift_02_assessment_tables.sql'),
];
const DOWN_FILES = [
  path.join(PA, 'rollback', '20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql'),
  path.join(PA, 'rollback', '20261229_sprint12_schema_drift_rollback.sql'),
];

function fail(msg) { console.error('[wp-b-roundtrip][fail-closed] ' + msg); process.exit(2); }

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

async function columnExists(client, table, column) {
  const r = await client.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name=$1 AND column_name=$2`, [table, column]);
  return r.rows.length > 0;
}

async function columnNullable(client, table, column) {
  const r = await client.query(
    `SELECT is_nullable FROM information_schema.columns
      WHERE table_schema='public' AND table_name=$1 AND column_name=$2`, [table, column]);
  return r.rows.length === 1 && r.rows[0].is_nullable === 'YES';
}

async function tableExists(client, table) {
  const r = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1`, [table]);
  return r.rows.length > 0;
}

async function triggerExists(client, table, trigger) {
  const r = await client.query(
    `SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=$1 AND tgname=$2`, [table, trigger]);
  return r.rows.length > 0;
}

// category_limit 上 (category,target_role) 复合唯一索引必须恰好 1 个。
async function compositeUniqueIndexCount(client) {
  const r = await client.query(
    `SELECT count(*)::int AS n FROM pg_index ix
      JOIN pg_class t ON t.oid=ix.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace
      JOIN pg_class c ON c.oid=ix.indexrelid
     WHERE n.nspname='public' AND t.relname='hse_assessment_category_limit'
       AND ix.indisunique
       AND array_length(ix.indkey::int[], 1) = 2`);
  return r.rows[0].n;
}

async function readChecks(client) {
  const out = {
    'menus.is_deleted': await columnExists(client, 'menus', 'is_deleted'),
    'employee.employment_relation': await columnExists(client, 'employee', 'employment_relation'),
    'employee.leave_date': await columnExists(client, 'employee', 'leave_date'),
    'category_limit.target_role': await columnExists(client, 'hse_assessment_category_limit', 'target_role'),
    'score.metric_id_nullable': await columnNullable(client, 'hse_assessment_score', 'metric_id'),
    'event_log.table': await tableExists(client, 'hse_assessment_event_log'),
    'event_log.trigger': await triggerExists(client, 'hse_assessment_event_log', 'trg_prevent_event_delete'),
    'metric_rule.table': await tableExists(client, 'hse_assessment_metric_rule'),
    'sanwei_monthly.table': await tableExists(client, 'hse_sanwei_score_monthly'),
    'category_limit.deduct_target': await columnExists(client, 'hse_assessment_category_limit', 'deduct_target'),
    'category_limit.rule_items': await columnExists(client, 'hse_assessment_category_limit', 'rule_items'),
  };
  out['category_limit.composite_unique_indexes'] = await compositeUniqueIndexCount(client);
  return out;
}

function allUpOk(c) {
  return c && Object.entries(c)
    .filter(([k]) => k !== 'category_limit.composite_unique_indexes')
    .every(([, v]) => v === true) && c['category_limit.composite_unique_indexes'] === 1;
}
function allDownOk(c) {
  return c && Object.entries(c)
    .filter(([k]) => k !== 'category_limit.composite_unique_indexes')
    .every(([, v]) => v === false) && c['category_limit.composite_unique_indexes'] === 0;
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outFile = outIdx >= 0 ? args[outIdx + 1] : null;
  const phaseIdx = args.indexOf('--phase');
  const phase = phaseIdx >= 0 ? args[phaseIdx + 1] : 'roundtrip';

  const target = assertSafeTarget(process.env);
  const upSql = UP_FILES.map((f) => ({ file: f, sql: fs.readFileSync(f, 'utf8') }));
  const downSql = DOWN_FILES.map((f) => ({ file: f, sql: fs.readFileSync(f, 'utf8') }));

  const pool = new Pool({
    host: target.host, port: target.port, user: process.env.DB_USER || 'postgres',
    database: target.db, max: 1, connectionTimeoutMillis: 5000,
  });
  const evidence = { startedAt: new Date().toISOString(), target, phase, upFiles: UP_FILES, downFiles: DOWN_FILES, steps: [] };
  const client = await pool.connect();
  try {
    const id = await client.query('SELECT current_database() db, current_user usr');
    if (id.rows[0].db !== target.db) fail(`连接库名不一致: ${id.rows[0].db}`);
    evidence.identity = id.rows[0];

    const applyOne = async (label, item) => {
      await client.query('BEGIN');
      try { await client.query(item.sql); await client.query('COMMIT'); }
      catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
      evidence.steps.push({ step: label, file: path.basename(item.file), status: 'applied' });
    };
    const applyUp = async (label) => { for (const f of upSql) await applyOne(`${label}:${path.basename(f.file)}`, f); };
    const applyDown = async (label) => { for (const f of downSql) await applyOne(`${label}:${path.basename(f.file)}`, f); };

    if (phase === 'up-only') {
      await applyUp('up-1');
      evidence.afterUp = await readChecks(client);
      evidence.ok = allUpOk(evidence.afterUp);
    } else if (phase === 'down-only') {
      await applyDown('down-1');
      evidence.afterDown = await readChecks(client);
      evidence.ok = allDownOk(evidence.afterDown);
    } else {
      await applyUp('up-1');
      evidence.afterUp = await readChecks(client);
      await applyUp('up-2-idempotent');
      evidence.afterUpIdempotent = await readChecks(client);
      await applyDown('down-1');
      evidence.afterDown = await readChecks(client);
      await applyUp('up-3-restore');
      evidence.afterUpRestored = await readChecks(client);

      evidence.ok = allUpOk(evidence.afterUp) && allUpOk(evidence.afterUpIdempotent) &&
        allDownOk(evidence.afterDown) && allUpOk(evidence.afterUpRestored);
    }
  } finally {
    client.release();
    await pool.end();
  }

  if (outFile) {
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    fs.writeFileSync(path.resolve(outFile), JSON.stringify(evidence, null, 2));
  }
  console.log(JSON.stringify({ ok: evidence.ok, db: target.db, phase, steps: evidence.steps.map((s) => s.step) }));
  if (!evidence.ok) process.exit(1);
}

main().catch((err) => {
  console.error(err.message || err);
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
