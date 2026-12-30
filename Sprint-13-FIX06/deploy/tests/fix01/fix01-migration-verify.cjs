#!/usr/bin/env node
/**
 * Sprint-13 FIX01 WP-C 迁移链 — 真实结构断言 + 往返（fail-closed）
 *
 * 任务：HSE-SPRINT13-FIX01-WP-C-MIGRATION
 * 对候选链（全部 PENDING APPROVAL，未入 schema_migrations 账本）逐对象做结构断言与
 * up / 幂等 / down / 幂等 down / 全链 down / 重连重放 往返比对：
 *
 *   up01 : server/sql/pending-approval/20261229_sprint12_schema_drift.sql
 *   up02 : server/sql/pending-approval/20261229_sprint12_schema_drift_02_assessment_tables.sql
 *   up13 : server/sql/pending-approval/20261229_sprint13_assessment_deduction_dedup.sql
 *   down13: pending-approval/rollback/20261229_sprint13_assessment_deduction_dedup_rollback.sql
 *   down02: pending-approval/rollback/20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql
 *   down01: pending-approval/rollback/20261229_sprint12_schema_drift_rollback.sql
 *
 * 快照覆盖（public schema）：表 / 列（类型/长度/可空/默认值）/ 约束（名称/类型/定义）/
 * 索引（名称/唯一/主键/ pg_get_indexdef 含列、谓词、方向）/ 触发器 / 函数 / 序列。
 *
 * 阶段（--phase）：
 *   roundtrip（默认）：调用方须先把基线 dump 恢复到 DB_NAME。
 *     0) 基线快照 baseline
 *     1) up01 → up02，快照 after0102
 *     2) up13，快照 afterUp13，断言 13 段结构
 *     3) 幂等重跑 up01 → up02 → up13，与 afterUp13 逐对象比对必须 0 差异
 *     4) down13，快照 afterDown13，与 after0102 逐对象比对必须 0 差异（13 段可完整还原）
 *     5) down13 再次执行（幂等），仍与 after0102 比对 0 差异
 *     6) down02 → down01，快照 afterDownBaseline，与 baseline 逐对象比对必须 0 差异
 *     7) 关闭旧连接重连，up01 → up02 → up13，断言 up 结构可重复建立
 *   snapshot：仅采集当前库结构快照到 --out。
 *   compare ：读取 --baseline / --snapshot 两份 JSON，输出差异；无差异 exit 0。
 *
 * fail-closed 守卫：DB_HOST 必须回环；DB_PORT 显式提供且非 5432；DB_NAME 匹配 ^test_[a-zA-Z0-9_]+$。
 * 迁移经 psql 子进程应用，强制 -v ON_ERROR_STOP=1；任一步非零退出即整体失败。
 *
 * 环境：DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_fix01_mig
 *       PSQL_BIN=D:\PostgreSQL\17\bin\psql.exe（可选）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const WORKTREE_ROOT = path.resolve(__dirname, '..', '..', '..');
const { Pool } = require(path.join(WORKTREE_ROOT, 'server', 'node_modules', 'pg'));

const PA = path.join(WORKTREE_ROOT, 'server', 'sql', 'pending-approval');
const UP01 = path.join(PA, '20261229_sprint12_schema_drift.sql');
const UP02 = path.join(PA, '20261229_sprint12_schema_drift_02_assessment_tables.sql');
const UP13 = path.join(PA, '20261229_sprint13_assessment_deduction_dedup.sql');
const DOWN13 = path.join(PA, 'rollback', '20261229_sprint13_assessment_deduction_dedup_rollback.sql');
const DOWN02 = path.join(PA, 'rollback', '20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql');
const DOWN01 = path.join(PA, 'rollback', '20261229_sprint12_schema_drift_rollback.sql');

const UP_CHAIN = [UP01, UP02, UP13];
const DOWN_CHAIN = [DOWN13, DOWN02, DOWN01];

const LOOPBACK = new Set(['127.0.0.1', 'localhost']);

function fail(msg) {
  console.error('[fix01-verify][fail-closed] ' + msg);
  process.exit(2);
}

function assertSafeTarget(env) {
  const host = String(env.DB_HOST || '127.0.0.1');
  if (!LOOPBACK.has(host)) fail(`DB_HOST 非回环: ${JSON.stringify(host)}`);
  const portRaw = env.DB_PORT;
  if (portRaw === undefined || String(portRaw).trim() === '') fail('DB_PORT 未显式提供，拒绝回落 5432');
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 5432) {
    fail(`DB_PORT 非法（1024-65535 且非 5432）: ${JSON.stringify(portRaw)}`);
  }
  const db = String(env.DB_NAME || '');
  if (!/^test_[a-zA-Z0-9_]+$/.test(db) || db === 'safety_dashboard') {
    fail(`目标库名不允许（仅专用 test_* 库）: ${JSON.stringify(db)}`);
  }
  return { host, port, db };
}

function psqlBin() { return process.env.PSQL_BIN || 'D:\\PostgreSQL\\17\\bin\\psql.exe'; }

function applyFile(target, file) {
  const args = [
    '-h', target.host, '-p', String(target.port),
    '-U', process.env.DB_USER || 'postgres', '-d', target.db,
    '-v', 'ON_ERROR_STOP=1', '-q', '-f', file,
  ];
  let stdout = ''; let stderr = ''; let exit = 0;
  try {
    stdout = execFileSync(psqlBin(), args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    exit = e.status !== undefined ? e.status : 1;
    stdout = e.stdout ? String(e.stdout) : '';
    stderr = e.stderr ? String(e.stderr) : String(e.message || e);
    const err = new Error(`psql 退出 ${exit}（file=${path.basename(file)}）: ${stderr.trim().slice(-500)}`);
    err.exit = exit; err.stdout = stdout; err.stderr = stderr;
    throw err;
  }
  return { exit, stdout, stderr };
}

// ---------------------------------------------------------------------------
// 结构快照
// ---------------------------------------------------------------------------

async function collectSnapshot(client) {
  const tables = new Map();
  const tablesRes = await client.query(
    `SELECT relname, relkind FROM pg_class rel JOIN pg_namespace n ON n.oid=rel.relnamespace
      WHERE n.nspname='public' AND rel.relkind IN ('r','p') ORDER BY rel.relname`);
  for (const r of tablesRes.rows) tables.set(`tbl:${r.relkind}:${r.relname}`, true);

  const columns = new Map();
  const colRes = await client.query(
    `SELECT table_name, column_name, udt_name, character_maximum_length,
            is_nullable, COALESCE(column_default,'') AS def
       FROM information_schema.columns WHERE table_schema='public'
      ORDER BY table_name, ordinal_position`);
  for (const r of colRes.rows) {
    columns.set(`${r.table_name}.${r.column_name}`, {
      udt: r.udt_name, len: r.character_maximum_length == null ? '' : r.character_maximum_length,
      nullable: r.is_nullable, def: String(r.def || '').replace(/\s+/g, ' ').trim(),
    });
  }

  const constraints = new Map();
  const conRes = await client.query(
    `SELECT rel.relname AS tbl, c.conname, c.contype, pg_get_constraintdef(c.oid) AS def
       FROM pg_constraint c JOIN pg_class rel ON rel.oid=c.conrelid
       JOIN pg_namespace n ON n.oid=rel.relnamespace
      WHERE n.nspname='public' ORDER BY rel.relname, c.conname`);
  for (const r of conRes.rows) {
    constraints.set(`${r.tbl}.${r.conname}`, { contype: r.contype, def: r.def.replace(/\s+/g, ' ').trim() });
  }

  const indexes = new Map();
  const idxRes = await client.query(
    `SELECT rel.relname AS tbl, idx.relname AS idx, ix.indisunique AS uniq,
            ix.indisprimary AS prim, pg_get_indexdef(ix.indexrelid) AS def
       FROM pg_index ix
       JOIN pg_class rel ON rel.oid=ix.indrelid JOIN pg_namespace n ON n.oid=rel.relnamespace
       JOIN pg_class idx ON idx.oid=ix.indexrelid
      WHERE n.nspname='public' ORDER BY rel.relname, idx.relname`);
  for (const r of idxRes.rows) {
    indexes.set(`${r.tbl}.${r.idx}`, { uniq: r.uniq, prim: r.prim, def: r.def.replace(/\s+/g, ' ').trim() });
  }

  const triggers = new Map();
  const trgRes = await client.query(
    `SELECT rel.relname AS tbl, tg.tgname, pg_get_triggerdef(tg.oid) AS def
       FROM pg_trigger tg JOIN pg_class rel ON rel.oid=tg.tgrelid
       JOIN pg_namespace n ON n.oid=rel.relnamespace
      WHERE n.nspname='public' AND NOT tg.tgisinternal ORDER BY rel.relname, tg.tgname`);
  for (const r of trgRes.rows) triggers.set(`${r.tbl}.${r.tgname}`, r.def.replace(/\s+/g, ' ').trim());

  const functions = new Map();
  const fnRes = await client.query(
    `SELECT p.proname, pg_get_function_arguments(p.oid) AS args
       FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' ORDER BY p.proname, pg_get_function_arguments(p.oid)`);
  for (const r of fnRes.rows) functions.set(`${r.proname}:${r.args}`, true);

  const sequences = new Map();
  const seqRes = await client.query(
    `SELECT s.relname FROM pg_class s JOIN pg_namespace n ON n.oid=s.relnamespace
      WHERE n.nspname='public' AND s.relkind='S' ORDER BY s.relname`);
  for (const r of seqRes.rows) sequences.set(`seq:${r.relname}`, true);

  return {
    collectedAt: new Date().toISOString(),
    tables: [...tables.keys()],
    columns: Object.fromEntries(columns),
    constraints: Object.fromEntries(constraints),
    indexes: Object.fromEntries(indexes),
    triggers: Object.fromEntries(triggers),
    functions: [...functions.keys()],
    sequences: [...sequences.keys()],
  };
}

function compareSnapshots(before, after) {
  const missing = []; const added = []; const modified = [];
  const compareMap = (kind, b, a) => {
    const bKeys = new Set(Object.keys(b || {}));
    const aKeys = new Set(Object.keys(a || {}));
    for (const k of bKeys) if (!aKeys.has(k)) missing.push(`${kind} ${k}`);
    for (const k of aKeys) if (!bKeys.has(k)) added.push(`${kind} ${k}`);
    for (const k of bKeys) {
      if (aKeys.has(k) && JSON.stringify(b[k]) !== JSON.stringify(a[k])) {
        modified.push({ kind, key: k, before: b[k], after: a[k] });
      }
    }
  };
  for (const k of new Set([...(before.tables || []), ...(after.tables || [])])) {
    const bHas = (before.tables || []).includes(k); const aHas = (after.tables || []).includes(k);
    if (bHas && !aHas) missing.push(`table ${k}`);
    if (!bHas && aHas) added.push(`table ${k}`);
  }
  for (const k of new Set([...(before.sequences || []), ...(after.sequences || [])])) {
    const bHas = (before.sequences || []).includes(k); const aHas = (after.sequences || []).includes(k);
    if (bHas && !aHas) missing.push(`sequence ${k}`);
    if (!bHas && aHas) added.push(`sequence ${k}`);
  }
  for (const k of new Set([...(before.functions || []), ...(after.functions || [])])) {
    const bHas = (before.functions || []).includes(k); const aHas = (after.functions || []).includes(k);
    if (bHas && !aHas) missing.push(`function ${k}`);
    if (!bHas && aHas) added.push(`function ${k}`);
  }
  compareMap('column', before.columns, after.columns);
  compareMap('constraint', before.constraints, after.constraints);
  compareMap('index', before.indexes, after.indexes);
  compareMap('trigger', before.triggers, after.triggers);
  return { missing, added, modified, identical: missing.length === 0 && added.length === 0 && modified.length === 0 };
}

function col(snap, table, c) { return snap.columns[`${table}.${c}`] || null; }
function hasTable(snap, t) { return snap.tables.includes(`tbl:r:${t}`) || snap.tables.includes(`tbl:p:${t}`); }

/** up 全链结构断言（01/02/13 上齐后应满足）。 */
function assertUpStructure(snap) {
  const problems = [];
  const require = (cond, msg) => { if (!cond) problems.push(msg); };

  // 01
  require(!!col(snap, 'menus', 'is_deleted'), 'menus.is_deleted 缺失');
  require(!!col(snap, 'employee', 'employment_relation'), 'employee.employment_relation 缺失');
  require(!!col(snap, 'employee', 'leave_date'), 'employee.leave_date 缺失');
  require(!!col(snap, 'hse_assessment_category_limit', 'target_role'), 'category_limit.target_role 缺失');
  const targetRole = col(snap, 'hse_assessment_category_limit', 'target_role');
  require(targetRole && targetRole.udt === 'varchar' && targetRole.nullable === 'NO',
    'category_limit.target_role 应为 varchar NOT NULL（实际: ' + JSON.stringify(targetRole) + '）');
  const metricId = col(snap, 'hse_assessment_score', 'metric_id');
  require(metricId && metricId.nullable === 'YES', 'score.metric_id 应为可空（实际: ' + JSON.stringify(metricId) + '）');
  require(hasTable(snap, 'hse_assessment_event_log'), 'hse_assessment_event_log 表缺失');
  require(!!snap.triggers['hse_assessment_event_log.trg_prevent_event_delete'], 'event_log 禁删触发器缺失');
  require(snap.functions.some((f) => f.startsWith('prevent_assessment_event_delete:')), 'prevent_assessment_event_delete 函数缺失');

  // 02
  require(hasTable(snap, 'hse_assessment_metric_rule'), 'hse_assessment_metric_rule 表缺失');
  require(hasTable(snap, 'hse_sanwei_score_monthly'), 'hse_sanwei_score_monthly 表缺失');
  require(!!snap.triggers['hse_assessment_metric_rule.trg_metric_rule_updated_at'], 'metric_rule updated_at 触发器缺失');
  for (const c of ['deduct_target', 'sort_order', 'rule_count', 'rule_names', 'rule_items']) {
    require(!!col(snap, 'hse_assessment_category_limit', c), `category_limit.${c} 缺失`);
  }

  // 13 — 事件日志可观测性列
  const retryCount = col(snap, 'hse_assessment_event_log', 'retry_count');
  require(retryCount && retryCount.udt === 'int4' && retryCount.nullable === 'NO' && retryCount.def === '0',
    'event_log.retry_count 应为 integer NOT NULL DEFAULT 0（实际: ' + JSON.stringify(retryCount) + '）');
  const nextRetry = col(snap, 'hse_assessment_event_log', 'next_retry_at');
  require(nextRetry && nextRetry.udt === 'timestamptz' && nextRetry.nullable === 'YES' && !/default/i.test(nextRetry.def),
    'event_log.next_retry_at 应为 timestamptz 可空且无默认值（实际: ' + JSON.stringify(nextRetry) + '）');
  const lastRetry = col(snap, 'hse_assessment_event_log', 'last_retry_at');
  require(lastRetry && lastRetry.udt === 'timestamptz' && lastRetry.nullable === 'YES' && !/default/i.test(lastRetry.def),
    'event_log.last_retry_at 应为 timestamptz 可空且无默认值（实际: ' + JSON.stringify(lastRetry) + '）');

  // 13 — 两段部分唯一索引：列、谓词、唯一性逐项核验
  // pg_get_indexdef 会把表达式渲染为 ((source_detail ->> 'kind'::text))，谓词渲染为
  // ((is_deleted = false) AND ...)，故归一化小写、去空格后再做包含匹配。
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').replace(/\s*->>\s*/g, '->>');
  const evIdx = snap.indexes['hse_assessment_deduction.uq_deduction_event_bizkey'];
  require(!!evIdx, '事件模式唯一索引 uq_deduction_event_bizkey 缺失');
  if (evIdx) {
    require(evIdx.uniq === true, 'uq_deduction_event_bizkey 应为 indisunique=true');
    const n = norm(evIdx.def);
    require(n.includes('cycle_id, target_id, deduction_source, source_table, source_id,') && n.includes("source_detail->>'kind'"),
      'uq_deduction_event_bizkey 列与顺序不符: ' + evIdx.def);
    require(n.includes('is_deleted = false') && n.includes('source_id is not null'),
      'uq_deduction_event_bizkey 部分谓词不符: ' + evIdx.def);
  }
  const moIdx = snap.indexes['hse_assessment_deduction.uq_deduction_monthly_bizkey'];
  require(!!moIdx, '月度模式唯一索引 uq_deduction_monthly_bizkey 缺失');
  if (moIdx) {
    require(moIdx.uniq === true, 'uq_deduction_monthly_bizkey 应为 indisunique=true');
    const n = norm(moIdx.def);
    require(n.includes('cycle_id, target_id, deduction_source, source_table,') && n.includes("source_detail->>'kind'") && n.includes("source_detail->>'deductkey'"),
      'uq_deduction_monthly_bizkey 列与顺序不符: ' + moIdx.def);
    require(n.includes('is_deleted = false') && n.includes('source_id is null'),
      'uq_deduction_monthly_bizkey 部分谓词不符: ' + moIdx.def);
  }

  // 基线既有 deduction 索引必须保留（down13 不得误删）
  for (const want of ['idx_deduction_cycle', 'idx_deduction_metric', 'idx_deduction_score',
    'idx_deduction_source', 'idx_deduction_status', 'idx_deduction_target', 'idx_deduction_type']) {
    require(!!snap.indexes[`hse_assessment_deduction.${want}`], `基线 deduction 索引 ${want} 缺失`);
  }
  return problems;
}

async function openPool(target) {
  const pool = new Pool({ host: target.host, port: target.port, user: process.env.DB_USER || 'postgres',
    database: target.db, max: 1, connectionTimeoutMillis: 10000 });
  const client = await pool.connect();
  const id = await client.query('SELECT current_database() db, current_user usr');
  if (id.rows[0].db !== target.db) fail(`连接库名不一致: ${id.rows[0].db}`);
  return { pool, client, identity: id.rows[0] };
}

function summarize(s) {
  return { tables: s.tables.length, columns: Object.keys(s.columns).length,
    constraints: Object.keys(s.constraints).length, indexes: Object.keys(s.indexes).length,
    triggers: Object.keys(s.triggers).length, functions: s.functions.length, sequences: s.sequences.length };
}

function writeEvidence(evidence, outFile) {
  if (!outFile) return;
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(path.resolve(outFile), JSON.stringify(evidence, null, 2));
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const phase = opt('--phase') || 'roundtrip';
  const outFile = opt('--out');
  const target = assertSafeTarget(process.env);

  for (const f of [...UP_CHAIN, ...DOWN_CHAIN]) {
    if (!fs.existsSync(f)) fail(`迁移文件不存在: ${f}`);
  }

  const evidence = { startedAt: new Date().toISOString(), target, phase,
    upFiles: UP_CHAIN, downFiles: DOWN_CHAIN, steps: [], problems: [] };

  if (phase === 'snapshot') {
    const { pool, client, identity } = await openPool(target);
    evidence.identity = identity;
    evidence.snapshot = await collectSnapshot(client);
    client.release(); await pool.end();
    writeEvidence(evidence, outFile);
    console.log(JSON.stringify({ ok: true, db: target.db, phase, keys: summarize(evidence.snapshot) }));
    return;
  }

  if (phase === 'compare') {
    const b = JSON.parse(fs.readFileSync(opt('--baseline'), 'utf8'));
    const a = JSON.parse(fs.readFileSync(opt('--snapshot'), 'utf8'));
    const cmp = compareSnapshots(b.snapshot || b, a.snapshot || a);
    evidence.compare = cmp;
    writeEvidence(evidence, outFile);
    console.log(JSON.stringify({ ok: cmp.identical, missing: cmp.missing.length,
      added: cmp.added.length, modified: cmp.modified.length }));
    if (!cmp.identical) process.exit(1);
    return;
  }

  const { pool, client, identity } = await openPool(target);
  evidence.identity = identity;
  try {
    const baseline = await collectSnapshot(client);
    evidence.baselineSummary = summarize(baseline);

    // 1) up01 → up02
    for (const f of [UP01, UP02]) {
      const r = applyFile(target, f);
      evidence.steps.push({ step: `up:${path.basename(f)}`, exit: r.exit });
    }
    const after0102 = await collectSnapshot(client);
    evidence.after0102 = after0102;

    // 2) up13
    const r13 = applyFile(target, UP13);
    evidence.steps.push({ step: `up:${path.basename(UP13)}`, exit: r13.exit });
    const afterUp13 = await collectSnapshot(client);
    evidence.afterUp13 = afterUp13;
    evidence.problems.push(...assertUpStructure(afterUp13));

    // 3) 幂等重跑全链
    for (const f of UP_CHAIN) {
      const r = applyFile(target, f);
      evidence.steps.push({ step: `up-idempotent:${path.basename(f)}`, exit: r.exit });
    }
    const afterIdem = await collectSnapshot(client);
    const idemDiff = compareSnapshots(afterUp13, afterIdem);
    evidence.idempotentIdentical = idemDiff.identical;
    if (!idemDiff.identical) evidence.problems.push(`幂等重跑后结构发生变化: ${JSON.stringify(idemDiff)}`);
    evidence.problems.push(...assertUpStructure(afterIdem));

    // 4) down13 → 与 after0102 比对（13 段完整还原 01/02 状态）
    const d13 = applyFile(target, DOWN13);
    evidence.steps.push({ step: `down:${path.basename(DOWN13)}`, exit: d13.exit });
    const afterDown13 = await collectSnapshot(client);
    evidence.afterDown13 = afterDown13;
    const down13Cmp = compareSnapshots(after0102, afterDown13);
    evidence.down13To0102 = down13Cmp;
    if (!down13Cmp.identical) evidence.problems.push(`down13 后与 01/02 状态不完全一致: missing=${down13Cmp.missing.length} added=${down13Cmp.added.length} modified=${down13Cmp.modified.length}`);

    // 5) down13 再次执行（幂等）
    const d13b = applyFile(target, DOWN13);
    evidence.steps.push({ step: `down-idempotent:${path.basename(DOWN13)}`, exit: d13b.exit });
    const afterDown13b = await collectSnapshot(client);
    const down13bCmp = compareSnapshots(after0102, afterDown13b);
    evidence.down13IdempotentIdentical = down13bCmp.identical;
    if (!down13bCmp.identical) evidence.problems.push(`down13 幂等重跑后与 01/02 状态不一致: ${JSON.stringify(down13bCmp)}`);

    // 6) down02 → down01，回基线
    for (const f of [DOWN02, DOWN01]) {
      const r = applyFile(target, f);
      evidence.steps.push({ step: `down:${path.basename(f)}`, exit: r.exit });
    }
    const afterDownBaseline = await collectSnapshot(client);
    evidence.afterDownBaseline = afterDownBaseline;
    const downBaseCmp = compareSnapshots(baseline, afterDownBaseline);
    evidence.downToBaseline = downBaseCmp;
    if (!downBaseCmp.identical) evidence.problems.push(`全链 down 后与基线不完全一致: missing=${downBaseCmp.missing.length} added=${downBaseCmp.added.length} modified=${downBaseCmp.modified.length}`);

    // 7) 重连后再次 up 全链
    client.release(); await pool.end();
    const reopen = await openPool(target);
    try {
      for (const f of UP_CHAIN) {
        const r = applyFile(target, f);
        evidence.steps.push({ step: `up-restore:${path.basename(f)}`, exit: r.exit });
      }
      const afterRestore = await collectSnapshot(reopen.client);
      evidence.problems.push(...assertUpStructure(afterRestore));
    } finally {
      reopen.client.release(); await reopen.pool.end();
    }
  } finally {
    try { client.release(); } catch (_) { /* 已释放 */ }
  }

  evidence.ok = evidence.problems.length === 0;
  evidence.finishedAt = new Date().toISOString();
  writeEvidence(evidence, outFile);
  console.log(JSON.stringify({ ok: evidence.ok, db: target.db, phase,
    problems: evidence.problems.length, steps: evidence.steps.map((s) => s.step) }));
  if (!evidence.ok) process.exit(1);
}

main().catch((err) => {
  console.error('[fix01-verify][fatal] ' + (err && err.message ? err.message : String(err)));
  try {
    const i = process.argv.indexOf('--out');
    const out = i >= 0 ? process.argv[i + 1] : null;
    if (out) {
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      fs.writeFileSync(path.resolve(out), JSON.stringify({ failed: true, error: String(err && err.message || err) }, null, 2));
    }
  } catch (_) { /* ignore */ }
  process.exit(1);
});
