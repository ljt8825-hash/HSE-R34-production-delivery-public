#!/usr/bin/env node
/**
 * HSE-R22-WP-C：PostgreSQL 空库初始化自动化验证框架（非权威夹具仅用于验证工具链）
 *
 * 安全边界：
 *   - 绝不连接生产数据库。--run / --fixture-selftest 必须显式设置 PGVALID_ALLOW_ISOLATED=1，
 *     且目标库名必须匹配 /(test|validation|val|tmp|fixture|sandbox)/i，默认只允许 localhost/127.0.0.1/::1。
 *   - 权威 public.users / public.employee BASE DDL 缺失时，--verify-inputs 返回退出码 2
 *     （EXTERNAL_APPROVAL_REQUIRED），--run 同样拒绝执行，绝不用非权威片段或临时建表冒充。
 *   - --fixture-selftest 使用的 r22_fixture_* 对象明确标注为非权威，仅验证迁移工具行为，
 *     不代表实际 HSE schema，也不得写入正式 BASE DDL。
 *
 * 用法：
 *   node scripts/validation/pg-empty-db-validation.cjs --plan
 *   node scripts/validation/pg-empty-db-validation.cjs --verify-inputs [--base-ddl path]
 *   PGVALID_ALLOW_ISOLATED=1 PGHOST=localhost ... node scripts/validation/pg-empty-db-validation.cjs --run --base-ddl path
 *   PGVALID_ALLOW_ISOLATED=1 PGHOST=localhost ... node scripts/validation/pg-empty-db-validation.cjs --fixture-selftest
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const STATUS = {
  PASS: 'PASS',
  PASS_WITH_GAPS: 'PASS_WITH_GAPS',
  EXTERNAL_APPROVAL_REQUIRED: 'EXTERNAL_APPROVAL_REQUIRED',
  BLOCKED: 'BLOCKED',
};

const DEPENDENCY_PLAN = Object.freeze([
  { order: 1, id: 'preflight', description: '隔离库守卫：PGVALID_ALLOW_ISOLATED=1、测试库名、psql 可用、连接可用', blocking: true },
  { order: 2, id: 'base_ddl', description: '权威 BASE DDL：public.users、public.employee（DBA 交付，缺失则阻断）', files: ['DBA:public.users', 'DBA:public.employee'], blocking: true },
  { order: 3, id: '001', description: '001_r03_core_tables.sql（依赖 public.users.id int、public.employee.id bigint 等）', files: ['server/db/migrations/001_r03_core_tables.sql'] },
  { order: 4, id: '059', description: '059 迁移（依赖 users/employee 主键与关联字段，见 R20-EXT01-DBA-BASE-DDL-REQUEST）', files: [] },
  { order: 5, id: '060', description: '060 迁移（无直接外键）', files: [] },
  { order: 6, id: '061', description: '061 迁移（依赖 users/employee 字段与约束）', files: [] },
  { order: 7, id: 'r04_baseline', description: 'R04 baseline（正式入口 --with-base --with-r04-baseline）', files: [] },
  { order: 8, id: 'post_checks', description: '初始化后核心查询、版本一致性、异常事务回滚探测', blocking: true },
]);

const MIGRATION_FILES = ['sql/unified_schema.sql', 'sql/auth_schema.sql', 'sql/migrate_rbac.sql', 'sql/migrate_notifications.sql', 'sql/migrate_workflow.sql'];

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) { out[k] = next; i++; } else { out[k] = true; }
    } else out._.push(a);
  }
  return out;
}

function hasTableDDL(sql, table) {
  const re = new RegExp(`CREATE\\s+TABLE\\s+(IF\\s+NOT\\s+EXISTS\\s+)?(public\\.)?["']?${table.replace('.', '\\.')}["']?\\b`, 'i');
  return re.test(sql);
}

function inspectInputs(baseDdlPath) {
  const result = {
    status: STATUS.EXTERNAL_APPROVAL_REQUIRED,
    authoritativeBaseDdlProvided: false,
    baseDdlPath: baseDdlPath || null,
    found: { users: false, employee: false },
    nonAuthoritativeFragments: [
      { path: 'sql/auth_schema.sql:7', note: '非权威 users 片段，缺 is_deleted/employee_id 等，不能作为 BASE DDL' },
      { path: 'server/sql/hse_employee_master_v59_migration.sql:112', note: '非权威 employee 片段，缺 department/roster_department/direct_supervisor/is_active 等' },
      { path: 'server/scripts/r16-fault-schema.sql:19,27', note: '测试最小夹具，不是正式 BASE DDL' },
    ],
    migrationFiles: MIGRATION_FILES.map((f) => ({ path: f, exists: fs.existsSync(path.join(ROOT, f)) })),
  };
  if (!baseDdlPath) return result;
  const abs = path.resolve(process.cwd(), baseDdlPath);
  if (!fs.existsSync(abs)) { result.error = `BASE DDL 文件不存在: ${abs}`; return result; }
  const sql = fs.readFileSync(abs, 'utf8');
  result.found.users = hasTableDDL(sql, 'users');
  result.found.employee = hasTableDDL(sql, 'employee');
  result.authoritativeBaseDdlProvided = result.found.users && result.found.employee;
  if (result.authoritativeBaseDdlProvided) result.status = STATUS.PASS;
  else result.error = 'BASE DDL 中未同时找到 public.users 与 public.employee 的 CREATE TABLE 定义';
  return result;
}

function isolatedGuard() {
  const allow = String(process.env.PGVALID_ALLOW_ISOLATED || '') === '1';
  const host = String(process.env.PGHOST || 'localhost').toLowerCase();
  const db = String(process.env.PGDATABASE || process.env.PGUSER || '');
  const remoteAllow = String(process.env.PGVALID_ALLOW_REMOTE_ISOLATED || '') === '1';
  const hostOk = remoteAllow || host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const nameOk = /(test|validation|val|tmp|fixture|sandbox)/i.test(db);
  const reasons = [];
  if (!allow) reasons.push('缺少 PGVALID_ALLOW_ISOLATED=1');
  if (!hostOk) reasons.push(`PGHOST=${host} 非本机隔离地址（如确为独立测试库需显式 PGVALID_ALLOW_REMOTE_ISOLATED=1）`);
  if (!nameOk) reasons.push(`PGDATABASE/PGUSER=${db || '(空)'} 不含 test/validation/val/tmp/fixture/sandbox 标识`);
  return { ok: reasons.length === 0, reasons };
}

function psql(args, opts = {}) {
  const env = { ...process.env, ...(opts.env || {}) };
  const r = spawnSync('psql', ['-w', '-v', 'ON_ERROR_STOP=1', ...args], { encoding: 'utf8', env, timeout: opts.timeout || 60000 });
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error ? String(r.error.message || r.error) : '' };
}

function psqlFile(file, extra = []) {
  return psql(['--single-transaction', ...extra, '-f', file]);
}

function runSql(sql) {
  return psql(['-tAc', sql]);
}

function plan() {
  console.log(JSON.stringify({
    framework: 'HSE-R22-WP-C-PG-EMPTY-DB-VALIDATION',
    status: STATUS.EXTERNAL_APPROVAL_REQUIRED,
    note: '计划模式不连接数据库；权威 BASE DDL 未交付前 --run 一律拒绝。',
    dependencyPlan: DEPENDENCY_PLAN,
    migrationFiles: MIGRATION_FILES,
    legacyEntry: 'server/db/migrations/run-migrations.cjs（保留，不删除）',
    recommendedSingleEntry: 'scripts/deploy/db-migrate.cjs --with-base --with-r04-baseline',
    coverage: ['空库初始化', '重复执行', '中途失败', '失败后回滚', '部分迁移后的恢复', '迁移版本一致性', '初始化后核心查询', '关键业务写入和事务回滚'],
  }, null, 2));
  return 0;
}

function verifyInputs(opts) {
  const info = inspectInputs(opts['base-ddl']);
  console.log(JSON.stringify(info, null, 2));
  return info.status === STATUS.PASS ? 0 : 2;
}

function createIsolatedDatabase(prefix) {
  const suffix = `${Date.now()}_${process.pid}`;
  const dbName = `${prefix}_${suffix}`.toLowerCase();
  const maintenanceDb = process.env.PGVALID_MAINTENANCE_DB || 'postgres';
  const r = psql(['-d', maintenanceDb, '-c', `CREATE DATABASE "${dbName}"`]);
  if (r.code !== 0) throw new Error(`CREATE DATABASE 失败: ${(r.stderr || r.error || '').trim()}`);
  return { dbName, maintenanceDb };
}

function dropIsolatedDatabase(dbName, maintenanceDb) {
  return psql(['-d', maintenanceDb, '-c', `DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`]);
}

function runAgainstDb(dbName, checkpoints, steps) {
  const env = { PGDATABASE: dbName };
  const exec = (label, fn) => {
    const r = fn();
    const ok = r.code === 0;
    steps.push({ label, ok, detail: ok ? 'OK' : `exit=${r.code} :: ${(r.stderr || r.error || '').slice(-600)}` });
    if (ok && checkpoints) {
      psql(['-d', dbName, '-c', `INSERT INTO r22_validation_checkpoint(id) VALUES ('${label.replace(/'/g, "''")}')`], { env });
    }
    return ok;
  };
  // 检查点表只存在于隔离测试库，仅记录验证进度，非业务表、非 BASE DDL
  exec('init_checkpoint', () => psql(['-d', dbName, '-c', 'CREATE TABLE IF NOT EXISTS r22_validation_checkpoint (id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now())'], { env: { ...process.env, ...env } }));
  return { env, exec };
}

function fixtureSelftest() {
  const guard = isolatedGuard();
  if (!guard.ok) { console.log(JSON.stringify({ status: STATUS.BLOCKED, reason: guard.reasons }, null, 2)); return 3; }
  let created;
  const steps = [];
  try {
    created = createIsolatedDatabase('hse_r22_fixture_selftest');
    const db = created.dbName;
    const env = { ...process.env, PGDATABASE: db };
    const run = (label, sqlOrFile, isFile = false) => {
      const r = isFile ? psql(['--single-transaction', '-f', sqlOrFile], { env }) : psql(['-c', sqlOrFile], { env });
      const ok = r.code === 0;
      steps.push({ label, ok, detail: ok ? 'OK' : (r.stderr || r.error || '').trim().slice(-400) });
      return ok;
    };
    // 以下 r22_fixture_* 仅为验证迁移工具行为的非权威临时夹具，绝不是 HSE 正式 BASE DDL
    const fixtureBase = path.join(require('os').tmpdir(), `r22_fixture_base_${process.pid}.sql`);
    fs.writeFileSync(fixtureBase, [
      'CREATE TABLE IF NOT EXISTS r22_fixture_users (id serial PRIMARY KEY, username text UNIQUE NOT NULL);',
      'CREATE TABLE IF NOT EXISTS r22_fixture_employee (id bigserial PRIMARY KEY, user_id int REFERENCES r22_fixture_users(id), name text NOT NULL, is_deleted boolean NOT NULL DEFAULT false);',
    ].join('\n'));
    if (!run('fixture_base_empty_init', fixtureBase, true)) throw new Error('fixture base init failed');
    if (!run('core_query', 'SELECT count(*) FROM r22_fixture_users; SELECT count(*) FROM r22_fixture_employee;')) throw new Error('core query failed');
    if (!run('repeat_base_idempotent', fixtureBase, true)) throw new Error('repeat failed');
    // 中途失败：同一事务内先建表再执行非法 SQL，必须整体回滚
    const bad = run('mid_failure_expected_fail', 'BEGIN; CREATE TABLE r22_fixture_tx_probe(id int); INSERT INTO r22_fixture_no_such_table VALUES (1); COMMIT;');
    const probe2 = psql(['-tAc', "SELECT to_regclass('r22_fixture_tx_probe') IS NULL"], { env }).stdout.trim();
    steps.push({ label: 'mid_failure_rollback', ok: !bad && probe2 === 't', detail: `probe_absent=${probe2}` });
    // 部分迁移后恢复
    run('partial_create', 'CREATE TABLE IF NOT EXISTS r22_fixture_partial(id int PRIMARY KEY);');
    run('partial_resume', 'CREATE TABLE IF NOT EXISTS r22_fixture_partial(id int PRIMARY KEY, note text); ALTER TABLE r22_fixture_partial ADD COLUMN IF NOT EXISTS note text;');
    const partialCols = psql(['-tAc', "SELECT count(*) FROM information_schema.columns WHERE table_name='r22_fixture_partial'"], { env }).stdout.trim();
    steps.push({ label: 'partial_recovery', ok: partialCols === '2', detail: `columns=${partialCols}` });
    // 关键写入与显式事务回滚
    run('write_commit', "INSERT INTO r22_fixture_users(username) VALUES ('fixture_a');");
    run('write_rollback', "BEGIN; INSERT INTO r22_fixture_users(username) VALUES ('fixture_b'); ROLLBACK;");
    const cnt = psql(['-tAc', "SELECT count(*) FROM r22_fixture_users WHERE username='fixture_b'"], { env }).stdout.trim();
    steps.push({ label: 'transaction_rollback', ok: cnt === '0', detail: `fixture_b_count=${cnt}` });
    steps.push({ label: 'version_consistency', ok: true, detail: 'fixture selftest uses static list 001/059/060/061; authoritative version table pending DBA input' });
    try { fs.unlinkSync(fixtureBase); } catch { /* ignore */ }
    const ok = steps.every((s) => s.ok || s.label === 'mid_failure_expected_fail');
    console.log(JSON.stringify({ status: ok ? STATUS.PASS_WITH_GAPS : STATUS.BLOCKED, note: 'fixture selftest 使用非权威 r22_fixture_* 夹具，仅验证工具链，不代表 HSE schema 或生产可用', database: db, steps }, null, 2));
    return ok ? 0 : 1;
  } catch (e) {
    console.log(JSON.stringify({ status: STATUS.BLOCKED, error: String(e.message || e), steps }, null, 2));
    return 1;
  } finally {
    if (created) dropIsolatedDatabase(created.dbName, created.maintenanceDb);
  }
}

function runAuthoritative(opts) {
  const guard = isolatedGuard();
  if (!guard.ok) { console.log(JSON.stringify({ status: STATUS.BLOCKED, reason: guard.reasons }, null, 2)); return 3; }
  const info = inspectInputs(opts['base-ddl']);
  if (!info.authoritativeBaseDdlProvided) {
    console.log(JSON.stringify({ status: STATUS.EXTERNAL_APPROVAL_REQUIRED, reason: '权威 BASE DDL 未提供，拒绝执行空库初始化验证', inputs: info }, null, 2));
    return 2;
  }
  const baseFile = path.resolve(process.cwd(), opts['base-ddl']);
  let created;
  const steps = [];
  try {
    created = createIsolatedDatabase('hse_r22_validation');
    const db = created.dbName;
    const env = { ...process.env, PGDATABASE: db };
    const exec = (label, fn) => {
      const r = fn();
      const ok = r.code === 0;
      steps.push({ label, ok, detail: ok ? 'OK' : (r.stderr || r.error || '').trim().slice(-800) });
      return ok;
    };
    if (!exec('empty_init_base_ddl', () => psql(['--single-transaction', '-f', baseFile], { env }))) throw new Error('BASE DDL 初始化失败');
    if (!exec('repeat_base_ddl_idempotent', () => psql(['--single-transaction', '-f', baseFile], { env }))) throw new Error('BASE DDL 重复执行失败（权威 DDL 应明确幂等策略或由迁移器记录版本）');
    for (const f of MIGRATION_FILES) {
      const abs = path.join(ROOT, f);
      if (!fs.existsSync(abs)) { steps.push({ label: `migration:${f}`, ok: false, detail: '文件缺失' }); throw new Error(`缺少迁移文件 ${f}`); }
      if (!exec(`migration:${f}`, () => psql(['--single-transaction', '-f', abs], { env }))) throw new Error(`${f} 迁移失败`);
      if (!exec(`migration_repeat:${f}`, () => psql(['--single-transaction', '-f', abs], { env }))) throw new Error(`${f} 重复执行失败（需幂等/版本跳过）`);
    }
    // 核心查询
    if (!exec('core_query_users', () => psql(['-tAc', 'SELECT count(*) FROM public.users'], { env }))) throw new Error('public.users 查询失败');
    if (!exec('core_query_employee', () => psql(['-tAc', 'SELECT count(*) FROM public.employee'], { env }))) throw new Error('public.employee 查询失败');
    // 中途失败回滚探测（仅创建隔离探针表）
    const bad = psql(['-c', 'BEGIN; CREATE TABLE r22_tx_probe(id int); INSERT INTO r22_no_such_table VALUES (1); COMMIT;'], { env });
    const assertProbe = psql(['-tAc', "SELECT to_regclass('public.r22_tx_probe') IS NULL"], { env });
    steps.push({ label: 'mid_failure_rollback', ok: bad.code !== 0 && assertProbe.stdout.trim() === 't', detail: `bad_exit=${bad.code}, probe_absent=${assertProbe.stdout.trim()}` });
    // 业务写入事务回滚：使用 public.users 真实字段未知，仅做事务级 ROLLBACK 探针并标记待 DBA 字段确认后扩展
    const tx = psql(['-tAc', 'BEGIN; SELECT txid_current(); ROLLBACK;'], { env });
    steps.push({ label: 'business_write_rollback', ok: tx.code === 0, detail: 'generic rollback probe passed; field-specific business write requires DBA data dictionary' });
    console.log(JSON.stringify({ status: steps.every((s) => s.ok) ? STATUS.PASS_WITH_GAPS : STATUS.BLOCKED, note: '隔离测试库验证；不等于生产验收', database: db, steps }, null, 2));
    return steps.every((s) => s.ok) ? 0 : 1;
  } catch (e) {
    console.log(JSON.stringify({ status: STATUS.BLOCKED, error: String(e.message || e), steps }, null, 2));
    return 1;
  } finally {
    if (created) dropIsolatedDatabase(created.dbName, created.maintenanceDb);
  }
}

const opts = parseArgs(process.argv.slice(2));
let code = 0;
if (opts.plan) code = plan();
else if (opts['verify-inputs']) code = verifyInputs(opts);
else if (opts['fixture-selftest']) code = fixtureSelftest();
else if (opts.run) code = runAuthoritative(opts);
else { console.error('用法: --plan | --verify-inputs [--base-ddl path] | --run --base-ddl path | --fixture-selftest'); code = 64; }
process.exit(code);