#!/usr/bin/env node
/**
 * Sprint-13 WP-B 迁移链 — 真实结构断言 + 往返（fail-closed）
 *
 * 任务：HSE-SPRINT13-WP-B-MIGRATION
 * 对 Sprint-12 候选链 01/02 与其 rollback 做逐对象结构断言（不只数索引数量）：
 *
 *   up 01: server/sql/pending-approval/20261229_sprint12_schema_drift.sql
 *   up 02: server/sql/pending-approval/20261229_sprint12_schema_drift_02_assessment_tables.sql
 *   down 02: rollback/20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql
 *   down 01: rollback/20261229_sprint12_schema_drift_rollback.sql
 *
 * 断言覆盖（public schema 目标对象）：
 *   - 列：列名 / udt 类型 / 长度 / 可空 / 默认值
 *   - 主键 / 唯一 / 检查 / 外键约束：约束名 / 类型 / pg_get_constraintdef 定义
 *   - 索引：索引名 / 是否唯一 / 是否主键 / pg_get_indexdef（列名、列顺序、谓词、方向）
 *   - 触发器：触发器名 / pg_get_triggerdef
 *   - 函数：函数名 / 参数签名
 *   - 序列 / 基表
 *
 * 阶段（--phase）：
 *   roundtrip（默认）：
 *     0) 连接当前库并采集 baseline 结构快照（调用方须先从基线 dump 恢复本库）
 *     1) up01 → up02，采集 afterUp 快照并断言 up 结构
 *     2) 再次 up01 → up02（幂等），断言 afterUpIdempotent 与 afterUp 完全一致、无重复对象
 *     3) down02 → down01，采集 afterDown 快照，与 baseline 全 schema 逐对象比对（必须 0 差异）
 *     4) up01 → up02，关闭旧连接、新建 Pool 重连，采集 afterRestore 快照并断言 up 结构
 *   snapshot：仅采集当前库结构快照到 --out（JSON），不做变更。
 *   compare：读取 --baseline 与 --snapshot 两份 JSON，输出差异；无差异 exit 0。
 *
 * fail-closed 守卫：
 *   - DB_HOST 必须为回环；DB_PORT 必须显式提供且非 5432；DB_NAME 匹配 ^test_[a-zA-Z0-9_]+$。
 *   - 迁移一律经 psql 子进程应用，强制 -v ON_ERROR_STOP=1；任一步非零退出即整体失败。
 *   - 任何结构断言不满足 → exit 1，不产生"半套"放行。
 *
 * 环境：
 *   DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_sprint13_mig
 *   PSQL_BIN=D:\PostgreSQL\17\bin\psql.exe（可选，默认该路径）
 *
 * 用法：
 *   node deploy/tests/sprint13/wp-b-structure-assert.cjs --phase roundtrip --out <evidence.json>
 *   node deploy/tests/sprint13/wp-b-structure-assert.cjs --phase snapshot --out snap.json
 *   node deploy/tests/sprint13/wp-b-structure-assert.cjs --phase compare --baseline b.json --snapshot c.json
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const WORKTREE_ROOT = path.resolve(__dirname, '..', '..', '..');
const SERVER_NODE_MODULES = path.join(WORKTREE_ROOT, 'server', 'node_modules');
const { Pool } = require(path.join(SERVER_NODE_MODULES, 'pg'));

const PA = path.join(WORKTREE_ROOT, 'server', 'sql', 'pending-approval');

const UP_FILES = [
  path.join(PA, '20261229_sprint12_schema_drift.sql'),
  path.join(PA, '20261229_sprint12_schema_drift_02_assessment_tables.sql'),
];
const DOWN_FILES = [
  path.join(PA, 'rollback', '20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql'),
  path.join(PA, 'rollback', '20261229_sprint12_schema_drift_rollback.sql'),
];

const TARGET_TABLES = [
  'hse_assessment_category_limit',
  'hse_assessment_score',
  'hse_assessment_event_log',
  'hse_assessment_metric_rule',
  'hse_sanwei_score_monthly',
  'menus',
  'employee',
];

const LOOPBACK = new Set(['127.0.0.1', 'localhost']);

function fail(msg) {
  console.error('[wp-b-assert][fail-closed] ' + msg);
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

function psqlBin() {
  return process.env.PSQL_BIN || 'D:\\PostgreSQL\\17\\bin\\psql.exe';
}

/** 经 psql 子进程应用一个迁移文件，强制 ON_ERROR_STOP=1；失败抛出并带 exit code。 */
function applyFile(target, file) {
  const args = [
    '-h', target.host,
    '-p', String(target.port),
    '-U', process.env.DB_USER || 'postgres',
    '-d', target.db,
    '-v', 'ON_ERROR_STOP=1',
    '-q',
    '-f', file,
  ];
  let stdout = '';
  let stderr = '';
  let exit = 0;
  try {
    stdout = execFileSync(psqlBin(), args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    exit = e.status !== undefined ? e.status : 1;
    stdout = e.stdout ? String(e.stdout) : '';
    stderr = e.stderr ? String(e.stderr) : String(e.message || e);
    const err = new Error(`psql 退出 ${exit}（file=${path.basename(file)}）: ${stderr.trim().slice(-500)}`);
    err.exit = exit;
    err.stdout = stdout;
    err.stderr = stderr;
    throw err;
  }
  return { exit, stdout, stderr };
}

// ---------------------------------------------------------------------------
// 结构快照采集（pg）
// ---------------------------------------------------------------------------

async function collectSnapshot(client) {
  const where = TARGET_TABLES.map((_, i) => `$${i + 1}`).join(', ');

  const tables = new Map();
  const tablesRes = await client.query(
    `SELECT relname, relkind FROM pg_class rel JOIN pg_namespace n ON n.oid=rel.relnamespace
      WHERE n.nspname='public' AND rel.relkind IN ('r','p') ORDER BY rel.relname`);
  for (const r of tablesRes.rows) tables.set(`tbl:${r.relkind}:${r.relname}`, true);

  const columns = new Map();
  const colRes = await client.query(
    `SELECT table_name, column_name, udt_name, character_maximum_length,
            is_nullable, COALESCE(column_default,'') AS def
       FROM information_schema.columns
      WHERE table_schema='public'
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
    indexes.set(`${r.tbl}.${r.idx}`, {
      uniq: r.uniq, prim: r.prim, def: r.def.replace(/\s+/g, ' ').trim(),
    });
  }

  const triggers = new Map();
  const trgRes = await client.query(
    `SELECT rel.relname AS tbl, tg.tgname, pg_get_triggerdef(tg.oid) AS def
       FROM pg_trigger tg JOIN pg_class rel ON rel.oid=tg.tgrelid
       JOIN pg_namespace n ON n.oid=rel.relnamespace
      WHERE n.nspname='public' AND NOT tg.tgisinternal ORDER BY rel.relname, tg.tgname`);
  for (const r of trgRes.rows) {
    triggers.set(`${r.tbl}.${r.tgname}`, r.def.replace(/\s+/g, ' ').trim());
  }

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

/** 全 schema 比对：返回 missing（before 有 after 无）、added（after 有 before 无）、modified（定义不同）。 */
function compareSnapshots(before, after) {
  const missing = [];
  const added = [];
  const modified = [];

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
    const bHas = (before.tables || []).includes(k);
    const aHas = (after.tables || []).includes(k);
    if (bHas && !aHas) missing.push(`table ${k}`);
    if (!bHas && aHas) added.push(`table ${k}`);
  }
  for (const k of new Set([...(before.sequences || []), ...(after.sequences || [])])) {
    const bHas = (before.sequences || []).includes(k);
    const aHas = (after.sequences || []).includes(k);
    if (bHas && !aHas) missing.push(`sequence ${k}`);
    if (!bHas && aHas) added.push(`sequence ${k}`);
  }
  for (const k of new Set([...(before.functions || []), ...(after.functions || [])])) {
    const bHas = (before.functions || []).includes(k);
    const aHas = (after.functions || []).includes(k);
    if (bHas && !aHas) missing.push(`function ${k}`);
    if (!bHas && aHas) added.push(`function ${k}`);
  }
  compareMap('column', before.columns, after.columns);
  compareMap('constraint', before.constraints, after.constraints);
  compareMap('index', before.indexes, after.indexes);
  compareMap('trigger', before.triggers, after.triggers);

  return { missing, added, modified, identical: missing.length === 0 && added.length === 0 && modified.length === 0 };
}

// ---------------------------------------------------------------------------
// Up 结构断言
// ---------------------------------------------------------------------------

function col(snap, table, col) {
  return snap.columns[`${table}.${col}`] || null;
}
function hasTable(snap, t) { return snap.tables.includes(`tbl:r:${t}`) || snap.tables.includes(`tbl:p:${t}`); }

function assertUpStructure(snap) {
  const problems = [];
  const require = (cond, msg) => { if (!cond) problems.push(msg); };

  // 01 列
  require(!!col(snap, 'menus', 'is_deleted'), 'menus.is_deleted 缺失');
  require(!!col(snap, 'employee', 'employment_relation'), 'employee.employment_relation 缺失');
  require(!!col(snap, 'employee', 'leave_date'), 'employee.leave_date 缺失');
  require(!!col(snap, 'hse_assessment_category_limit', 'target_role'), 'category_limit.target_role 缺失');
  const targetRole = col(snap, 'hse_assessment_category_limit', 'target_role');
  require(targetRole && targetRole.udt === 'varchar' && targetRole.nullable === 'NO',
    'category_limit.target_role 应为 varchar NOT NULL（实际: ' + JSON.stringify(targetRole) + '）');
  const metricId = col(snap, 'hse_assessment_score', 'metric_id');
  require(metricId && metricId.nullable === 'YES', 'score.metric_id 应为可空（实际: ' + JSON.stringify(metricId) + '）');

  // 01 新表/函数/触发器
  require(hasTable(snap, 'hse_assessment_event_log'), 'hse_assessment_event_log 表缺失');
  require(!!snap.triggers['hse_assessment_event_log.trg_prevent_event_delete'],
    'event_log 禁删触发器缺失');
  require(snap.functions.some((f) => f.startsWith('prevent_assessment_event_delete:')),
    'prevent_assessment_event_delete 函数缺失');

  // 02 新表/触发器
  require(hasTable(snap, 'hse_assessment_metric_rule'), 'hse_assessment_metric_rule 表缺失');
  require(hasTable(snap, 'hse_sanwei_score_monthly'), 'hse_sanwei_score_monthly 表缺失');
  require(!!snap.triggers['hse_assessment_metric_rule.trg_metric_rule_updated_at'],
    'metric_rule updated_at 触发器缺失');

  // 02 运行期列
  for (const c of ['deduct_target', 'sort_order', 'rule_count', 'rule_names', 'rule_items']) {
    require(!!col(snap, 'hse_assessment_category_limit', c), `category_limit.${c} 缺失`);
  }

  // 复合唯一索引核验：列名、列顺序、谓词、唯一性（不靠计数）
  const catIdx = Object.entries(snap.indexes).filter(([k]) => k.startsWith('hse_assessment_category_limit.'));
  const composite = catIdx.filter(([, v]) => v.def.includes('(category, target_role)'));
  require(composite.length === 1, `category_limit 复合唯一索引应为 1 个（实际 ${composite.length}）`);
  if (composite.length === 1) {
    const [, v] = composite[0];
    require(v.uniq === true, '复合唯一索引 indisunique 应为 true');
    require(!/WHERE/i.test(v.def), '复合唯一索引不应带部分谓词');
  }
  // up 状态下不应残留基线单列唯一约束 uq_category_limit
  require(!snap.constraints['hse_assessment_category_limit.uq_category_limit'],
    'up 状态不应残留基线单列唯一约束 uq_category_limit');

  // metric_rule 四个索引（含重命名的 valid_time）
  const ruleIdx = Object.keys(snap.indexes).filter((k) => k.startsWith('hse_assessment_metric_rule.'));
  for (const want of ['idx_rule_metric_active', 'idx_rule_object_type', 'idx_metric_rule_valid_time', 'idx_rule_priority']) {
    require(ruleIdx.includes(`hse_assessment_metric_rule.${want}`), `metric_rule 索引 ${want} 缺失`);
  }

  return problems;
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

async function openPool(target) {
  const pool = new Pool({ host: target.host, port: target.port, user: process.env.DB_USER || 'postgres',
    database: target.db, max: 1, connectionTimeoutMillis: 10000 });
  const client = await pool.connect();
  const id = await client.query('SELECT current_database() db, current_user usr');
  if (id.rows[0].db !== target.db) fail(`连接库名不一致: ${id.rows[0].db}`);
  return { pool, client, identity: id.rows[0] };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  const phase = opt('--phase') || 'roundtrip';
  const outFile = opt('--out');
  const target = assertSafeTarget(process.env);

  for (const f of [...UP_FILES, ...DOWN_FILES]) {
    if (!fs.existsSync(f)) fail(`迁移文件不存在: ${f}`);
  }

  const evidence = {
    startedAt: new Date().toISOString(),
    target, phase,
    upFiles: UP_FILES, downFiles: DOWN_FILES,
    steps: [], problems: [],
  };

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
    console.log(JSON.stringify({ ok: cmp.identical, missing: cmp.missing.length, added: cmp.added.length, modified: cmp.modified.length }));
    if (!cmp.identical) process.exit(1);
    return;
  }

  // roundtrip
  const { pool, client, identity } = await openPool(target);
  evidence.identity = identity;
  try {
    const baseline = await collectSnapshot(client);
    evidence.baselineSummary = summarize(baseline);

    // 1) up 01 -> 02
    for (const f of UP_FILES) {
      const r = applyFile(target, f);
      evidence.steps.push({ step: `up:${path.basename(f)}`, exit: r.exit });
    }
    let snap = await collectSnapshot(client);
    evidence.afterUp = snap;
    let problems = assertUpStructure(snap);
    evidence.problems.push(...problems);

    // 2) 幂等重跑 up01 -> 02
    for (const f of UP_FILES) {
      const r = applyFile(target, f);
      evidence.steps.push({ step: `up-idempotent:${path.basename(f)}`, exit: r.exit });
    }
    const snapIdem = await collectSnapshot(client);
    evidence.afterUpIdempotent = snapIdem;
    const idemDiff = compareSnapshots(snap, snapIdem);
    evidence.idempotentIdentical = idemDiff.identical;
    if (!idemDiff.identical) evidence.problems.push(`幂等重跑后结构发生变化: ${JSON.stringify(idemDiff)}`);
    evidence.problems.push(...assertUpStructure(snapIdem));

    // 3) down 02 -> 01，回 baseline 全 schema 比对
    for (const f of DOWN_FILES) {
      const r = applyFile(target, f);
      evidence.steps.push({ step: `down:${path.basename(f)}`, exit: r.exit });
    }
    const afterDown = await collectSnapshot(client);
    evidence.afterDown = afterDown;
    const downCmp = compareSnapshots(baseline, afterDown);
    evidence.downToBaseline = downCmp;
    if (!downCmp.identical) evidence.problems.push(`down 后与基线不完全一致: missing=${downCmp.missing.length} added=${downCmp.added.length} modified=${downCmp.modified.length}`);

    // 4) 重连后再次 up01 -> 02
    client.release(); await pool.end();
    const reopen = await openPool(target);
    const pool2 = reopen.pool, client2 = reopen.client;
    try {
      for (const f of UP_FILES) {
        const r = applyFile(target, f);
        evidence.steps.push({ step: `up-restore:${path.basename(f)}`, exit: r.exit });
      }
      const afterRestore = await collectSnapshot(client2);
      evidence.afterRestore = afterRestore;
      evidence.problems.push(...assertUpStructure(afterRestore));
    } finally {
      client2.release(); await pool2.end();
    }
  } finally {
    // ensure client released if still held
    try { client.release(); } catch (_) { /* already released */ }
  }

  evidence.ok = evidence.problems.length === 0;
  evidence.finishedAt = new Date().toISOString();
  writeEvidence(evidence, outFile);
  console.log(JSON.stringify({
    ok: evidence.ok, db: target.db, phase,
    problems: evidence.problems.length,
    steps: evidence.steps.map((s) => s.step),
  }));
  if (!evidence.ok) process.exit(1);
}

function summarize(s) {
  return {
    tables: s.tables.length, columns: Object.keys(s.columns).length,
    constraints: Object.keys(s.constraints).length, indexes: Object.keys(s.indexes).length,
    triggers: Object.keys(s.triggers).length, functions: s.functions.length, sequences: s.sequences.length,
  };
}

function writeEvidence(evidence, outFile) {
  if (!outFile) return;
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(path.resolve(outFile), JSON.stringify(evidence, null, 2));
}

main().catch((err) => {
  console.error('[wp-b-assert][fatal] ' + (err && err.message ? err.message : String(err)));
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
