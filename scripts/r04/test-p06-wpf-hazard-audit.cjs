#!/usr/bin/env node
/**
 * HSE-R04-PARALLEL-INTEGRATION-06 / WP-F：隐患双主表（hazards vs hazard_record）审计隔离验证
 *
 * 红线：
 * - 只连接 127.0.0.1:5432 的隔离测试库 test_hse_r04_p06_wpf（可用 R04_TEST_DB 指定其它 test_hse_r04_p06_* 库，但硬校验前缀）。
 * - 不读取 .env、不 require server/config/db（避免 dotenv 加载与生产池）。
 * - 所有夹具 DDL/数据只落专用临时 schema `wpf_audit_fixture`，结束时 DROP SCHEMA ... CASCADE 并断言零残留。
 * - 绝不触碰 public.hazards / public.hazard_record（断言二者在 public 不存在），不改 schema_migrations，不改任何业务表。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { createRequire } = require('module');

const ROOT = path.resolve(__dirname, '..', '..');
const serverRequire = createRequire(path.join(ROOT, 'server', 'package.json'));
const { Pool } = serverRequire('pg');

const EXPECTED_DB = process.env.R04_TEST_DB || 'test_hse_r04_p06_wpf';
assert.strictEqual(typeof EXPECTED_DB, 'string');
assert.ok(EXPECTED_DB.startsWith('test_hse_r04_p06_'), `红线：目标库名必须以 test_hse_r04_p06_ 开头，当前为 ${EXPECTED_DB}`);
assert.strictEqual(EXPECTED_DB, 'test_hse_r04_p06_wpf', '本审计脚本默认锁定隔离库 test_hse_r04_p06_wpf（拒绝误配其它库）');

const SCHEMA = 'wpf_audit_fixture';
const T_EMP = `${SCHEMA}.employee`;
const T_HZ = `${SCHEMA}.hazards`;
const T_HR = `${SCHEMA}.hazard_record`;

// === 自动内联生成自 canonical DDL 元数据（无外部文件运行时依赖） ===
const HAZARDS_BASE_COLS = [
  "id BIGSERIAL NOT NULL PRIMARY KEY",
  "no INTEGER",
  "hazard_date DATE",
  "township VARCHAR(32)",
  "category VARCHAR(32)",
  "level VARCHAR(16) DEFAULT '一般'",
  "description TEXT NOT NULL",
  "location VARCHAR(128)",
  "measure TEXT",
  "deadline DATE",
  "checker VARCHAR(128)",
  "responsible_dept VARCHAR(64)",
  "fixer VARCHAR(64)",
  "fix_date DATE",
  "status VARCHAR(16) DEFAULT '未完成'",
  "verify_user VARCHAR(32)",
  "verify_date DATE",
  "remark VARCHAR(512)",
  "created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP",
  "updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP",
  "is_deleted BOOLEAN NOT NULL DEFAULT false"
];
const HAZARDS_MIG_ALTERS = [
  "responsible_dept VARCHAR(128)",
  "responsible_dept_id BIGINT",
  "hazard_source VARCHAR(64) DEFAULT 'daily_check'",
  "hazard_category VARCHAR(64)",
  "hazard_level VARCHAR(32)",
  "post_name VARCHAR(128)",
  "area VARCHAR(128)",
  "related_risk_ids JSONB DEFAULT '[]'::jsonb",
  "deadline_date DATE",
  "actual_rectify_date DATE"
];
const HAZARDS_ENSURE_ALTERS = [
  "related_risk_id BIGINT",
  "risk_level VARCHAR(32)",
  "finder_id BIGINT",
  "responsible_id BIGINT",
  "corrector_id BIGINT",
  "hazard_type VARCHAR(64)",
  "location VARCHAR(255)",
  "grid_id BIGINT",
  "rectification TEXT",
  "reviewer_id BIGINT",
  "rectify_date DATE",
  "review_date DATE",
  "review_result VARCHAR(32)",
  "deadline_days INT DEFAULT 30"
];
const HAZARDS_V68_COLS = [
  "checker_id INTEGER",
  "fixer_id INTEGER"
];
const HAZARDS_DEMO_ALTERS = [
  "is_demo BOOLEAN DEFAULT false"
];
const HR_BASE_COLS = [
  "id BIGSERIAL NOT NULL PRIMARY KEY",
  "hazard_code VARCHAR(64) NOT NULL",
  "task_id BIGINT NOT NULL",
  "record_id BIGINT",
  "employee_id BIGINT NOT NULL",
  "department_id BIGINT",
  "position_id BIGINT",
  "hazard_level VARCHAR(20) NOT NULL DEFAULT 'medium'",
  "hazard_category VARCHAR(32) NOT NULL",
  "hazard_type VARCHAR(64)",
  "description TEXT NOT NULL",
  "location VARCHAR(128)",
  "photos JSONB",
  "evidence JSONB",
  "root_cause TEXT",
  "ai_root_cause_analysis TEXT",
  "ai_suggestion TEXT",
  "ai_confidence DECIMAL(5,2)",
  "responsible_id BIGINT NOT NULL",
  "corrective_actions JSONB",
  "deadline_date DATE NOT NULL",
  "actual_completion_date DATE",
  "status VARCHAR(20) NOT NULL DEFAULT 'open'",
  "review_status VARCHAR(20) DEFAULT 'pending'",
  "review_comment TEXT",
  "reviewer_id BIGINT",
  "review_date DATE",
  "is_closed BOOLEAN NOT NULL DEFAULT FALSE",
  "is_deleted BOOLEAN NOT NULL DEFAULT FALSE",
  "created_by BIGINT",
  "created_at TIMESTAMP NOT NULL DEFAULT NOW()",
  "updated_at TIMESTAMP NOT NULL DEFAULT NOW()"
];
const HR_V65_ALTERS = [
  "source_type VARCHAR(32)",
  "source_id BIGINT",
  "confirmed_by BIGINT",
  "confirmed_at TIMESTAMP"
];
const HR_V66_ALTERS = [
  "ai_suggestions TEXT",
  "ai_risk_hint TEXT",
  "report_date TIMESTAMP",
  "reported_by BIGINT",
  "hazard_level VARCHAR(20)",
  "hazard_type VARCHAR(32)",
  "location VARCHAR(128)",
  "hazard_title VARCHAR(256)",
  "hazard_description TEXT",
  "hazard_code VARCHAR(64)"
];
const EXPECTED_HZ_NAMES = [
  "actual_rectify_date",
  "area",
  "category",
  "checker",
  "checker_id",
  "corrector_id",
  "created_at",
  "deadline",
  "deadline_date",
  "deadline_days",
  "description",
  "finder_id",
  "fix_date",
  "fixer",
  "fixer_id",
  "grid_id",
  "hazard_category",
  "hazard_date",
  "hazard_level",
  "hazard_source",
  "hazard_type",
  "id",
  "is_deleted",
  "is_demo",
  "level",
  "location",
  "measure",
  "no",
  "post_name",
  "rectification",
  "rectify_date",
  "related_risk_id",
  "related_risk_ids",
  "remark",
  "responsible_dept",
  "responsible_dept_id",
  "responsible_id",
  "review_date",
  "review_result",
  "reviewer_id",
  "risk_level",
  "status",
  "township",
  "updated_at",
  "verify_date",
  "verify_user"
];
const EXPECTED_HR_NAMES = [
  "actual_completion_date",
  "ai_confidence",
  "ai_risk_hint",
  "ai_root_cause_analysis",
  "ai_suggestion",
  "ai_suggestions",
  "confirmed_at",
  "confirmed_by",
  "corrective_actions",
  "created_at",
  "created_by",
  "deadline_date",
  "department_id",
  "description",
  "employee_id",
  "evidence",
  "hazard_category",
  "hazard_code",
  "hazard_description",
  "hazard_level",
  "hazard_title",
  "hazard_type",
  "id",
  "is_closed",
  "is_deleted",
  "location",
  "photos",
  "position_id",
  "record_id",
  "report_date",
  "reported_by",
  "responsible_id",
  "review_comment",
  "review_date",
  "review_status",
  "reviewer_id",
  "root_cause",
  "source_id",
  "source_type",
  "status",
  "task_id",
  "updated_at"
];
const EXPECTED_COMMON = [
  "created_at",
  "deadline_date",
  "description",
  "hazard_category",
  "hazard_level",
  "hazard_type",
  "id",
  "is_deleted",
  "location",
  "responsible_id",
  "review_date",
  "reviewer_id",
  "status",
  "updated_at"
];

function p(rel) { return path.join(ROOT, rel); }
function readRel(rel) { return fs.readFileSync(p(rel), 'utf8'); }
function assertInc(rel, needle) {
  const txt = readRel(rel);
  assert.ok(txt.includes(needle), `${rel} 缺少预期文本：${JSON.stringify(needle)}`);
}
function assertNotInc(rel, needle) {
  const txt = readRel(rel);
  assert.ok(!txt.includes(needle), `${rel} 不应包含文本：${JSON.stringify(needle)}`);
}
function assertRe(rel, re) {
  const txt = readRel(rel);
  assert.ok(re.test(txt), `${rel} 不匹配预期正则：${re}`);
}
function walkFiles(dir, filter, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', '_releases', '.bak'].includes(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(full, filter, out);
    else if (filter(e.name, full)) out.push(full);
  }
  return out;
}
function blockBetween(txt, startMarker, endMarker) {
  const s = txt.indexOf(startMarker);
  assert.ok(s >= 0, `找不到起始标记 ${startMarker}`);
  const e = txt.indexOf(endMarker, s + startMarker.length);
  assert.ok(e >= 0, `找不到结束标记 ${endMarker}`);
  return txt.slice(s, e);
}

const pool = new Pool({
  host: '127.0.0.1',
  port: 5432,
  user: 'postgres',
  password: 'test-only',
  database: EXPECTED_DB,
  max: 4,
  connectionTimeoutMillis: 10000,
});

const baseline = { publicTables: [], schemaMigrations: -1 };

const checks = [];
function check(name, fn) { checks.push({ name, fn }); }

// ---------------------------------------------------------------- 01
check('连接与隔离库红线校验', async () => {
  const r = await pool.query('SELECT current_database() AS db, inet_server_addr()::text AS ip');
  assert.strictEqual(r.rows[0].db, EXPECTED_DB);
  assert.ok(r.rows[0].db.startsWith('test_hse_r04_p06_'));
  assert.ok(String(r.rows[0].ip).startsWith('127.0.0.1'), `inet_server_addr 非本机回环：${r.rows[0].ip}`);

  const t = await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name");
  baseline.publicTables = t.rows.map(x => x.table_name);
  assert.ok(baseline.publicTables.length > 0, 'public 基线表集合不应为空');

  assert.ok(baseline.publicTables.includes('schema_migrations'), 'public.schema_migrations 应存在');
  const m = await pool.query('SELECT count(*)::int AS n FROM public.schema_migrations');
  baseline.schemaMigrations = m.rows[0].n;
  assert.strictEqual(baseline.schemaMigrations, 1, 'schema_migrations 基线行数应为 1');

  await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  return `db=${r.rows[0].db} addr=${r.rows[0].ip} public表=${baseline.publicTables.length} schema_migrations=${baseline.schemaMigrations}`;
});

// ---------------------------------------------------------------- 02
check('基线隔离库边界断言（public 无两表、ID 域、审计表无 FK）', async () => {
  const reg = await pool.query("SELECT to_regclass('public.hazards') AS hz, to_regclass('public.hazard_record') AS hr");
  assert.strictEqual(reg.rows[0].hz, null, 'public.hazards 不应存在（防误写）');
  assert.strictEqual(reg.rows[0].hr, null, 'public.hazard_record 不应存在（防误写）');

  const c = await pool.query(
    "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND ((table_name='employee' AND column_name='id') OR (table_name='users' AND column_name IN ('id','employee_id')))"
  );
  const map = Object.fromEntries(c.rows.map(x => [`${x.table_name}.${x.column_name}`, x.data_type]));
  assert.strictEqual(map['employee.id'], 'bigint');
  assert.strictEqual(map['users.id'], 'integer');
  assert.strictEqual(map['users.employee_id'], 'bigint');

  const fk = await pool.query(
    "SELECT pg_get_constraintdef(con.oid) AS def FROM pg_constraint con JOIN pg_class rel ON rel.oid = con.conrelid JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace WHERE nsp.nspname='public' AND rel.relname='r04_hazard_transition_audit' AND con.contype='f'"
  );
  const defs = fk.rows.map(x => x.def);
  assert.ok(defs.length >= 1 && defs.some(d => d.includes('REFERENCES employee(id)')), `应有 actor_employee_id→employee(id) FK，实际：${defs.join(';')}`);
  assert.ok(!defs.some(d => /hazards\b|hazard_record\b/.test(d)), 'r04_hazard_transition_audit 的 FK 不得指向 hazards 或 hazard_record');
  return `employee.id=bigint, users.id=integer, users.employee_id=bigint；audit FK=${defs.length}（无 hazard_id FK）`;
});

// ---------------------------------------------------------------- 03
check('hazards 临时 schema 实建 DDL 推导 46 列与 IF NOT EXISTS 漂移', async () => {
  await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await pool.query(`CREATE SCHEMA ${SCHEMA}`);
  await pool.query(`CREATE TABLE ${T_EMP} (id BIGINT PRIMARY KEY, name VARCHAR(64))`);
  await pool.query(`INSERT INTO ${T_EMP} (id, name) VALUES (77, 'FK验证员工'), (78, '留存员工')`);
  await pool.query(`CREATE TABLE ${T_HZ} (\n  ${HAZARDS_BASE_COLS.join(',\n  ')}\n)`);
  const baseCnt = await pool.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema=$1 AND table_name='hazards'", [SCHEMA]);
  assert.strictEqual(baseCnt.rows[0].n, 21, 'hazards base 应为 21 列');

  const allAlters = [
    ...HAZARDS_MIG_ALTERS,
    ...HAZARDS_ENSURE_ALTERS,
    ...HAZARDS_V68_COLS,
    ...HAZARDS_DEMO_ALTERS,
  ];
  for (const def of allAlters) {
    await pool.query(`ALTER TABLE ${T_HZ} ADD COLUMN IF NOT EXISTS ${def}`);
  }
  // 重复模拟 riskControlService.js:225-226 的二次 ALTER（应完全 no-op）
  await pool.query(`ALTER TABLE ${T_HZ} ADD COLUMN IF NOT EXISTS related_risk_id BIGINT`);
  await pool.query(`ALTER TABLE ${T_HZ} ADD COLUMN IF NOT EXISTS risk_level VARCHAR(32)`);

  await pool.query(`ALTER TABLE ${T_HZ} ADD CONSTRAINT fk_hazards_checker_id FOREIGN KEY (checker_id) REFERENCES ${T_EMP}(id) ON DELETE SET NULL`);
  await pool.query(`ALTER TABLE ${T_HZ} ADD CONSTRAINT fk_hazards_fixer_id FOREIGN KEY (fixer_id) REFERENCES ${T_EMP}(id) ON DELETE SET NULL`);

  const idxSqls = [
    `CREATE INDEX idx_haz_no ON ${T_HZ} (no)`,
    `CREATE INDEX idx_haz_date ON ${T_HZ} (hazard_date)`,
    `CREATE INDEX idx_haz_township ON ${T_HZ} (township)`,
    `CREATE INDEX idx_haz_status ON ${T_HZ} (status)`,
    `CREATE INDEX idx_haz_level ON ${T_HZ} (level)`,
    `CREATE INDEX idx_haz_deadline ON ${T_HZ} (deadline)`,
    `CREATE INDEX idx_haz_fixdate ON ${T_HZ} (fix_date)`,
    `CREATE INDEX idx_haz_deleted ON ${T_HZ} (is_deleted)`,
    `CREATE INDEX idx_hazards_hazard_type ON ${T_HZ}(hazard_type)`,
    `CREATE INDEX idx_hazards_responsible_id ON ${T_HZ}(responsible_id)`,
    `CREATE INDEX idx_hazards_grid_id ON ${T_HZ}(grid_id)`,
    `CREATE INDEX idx_hazards_status ON ${T_HZ}(status)`,
    `CREATE INDEX idx_hazards_risk_level ON ${T_HZ}(risk_level)`,
    `CREATE INDEX idx_hazards_checker_id ON ${T_HZ}(checker_id)`,
    `CREATE INDEX idx_hazards_fixer_id ON ${T_HZ}(fixer_id)`,
  ];
  for (const s of idxSqls) await pool.query(s);

  const colR = await pool.query("SELECT column_name, data_type, character_maximum_length, is_nullable, column_default FROM information_schema.columns WHERE table_schema=$1 AND table_name='hazards' ORDER BY ordinal_position", [SCHEMA]);
  assert.strictEqual(colR.rows.length, 46, `推导后 hazards 应为 46 列，实际 ${colR.rows.length}`);
  const names = colR.rows.map(r => r.column_name).slice().sort();
  assert.deepStrictEqual(names, EXPECTED_HZ_NAMES.slice().sort());
  const by = Object.fromEntries(colR.rows.map(r => [r.column_name, r]));
  assert.strictEqual(by.location.character_maximum_length, 128, 'location 应保持 base VARCHAR(128)，ensureTables 的 255 应为 no-op');
  assert.strictEqual(by.responsible_dept.character_maximum_length, 64, 'responsible_dept 应保持 base VARCHAR(64)，migrate 的 128 应为 no-op');
  assert.ok(String(by.status.column_default).includes('未完成'));
  assert.strictEqual(by.status.is_nullable, 'YES');
  assert.strictEqual(by.deadline_days.column_default, '30');
  assert.strictEqual(by.is_deleted.is_nullable, 'NO');
  assert.strictEqual(by.is_deleted.column_default, 'false');
  assert.strictEqual(by.is_demo.is_nullable, 'YES');

  const con = await pool.query(
    "SELECT con.contype, con.conname, con.confdeltype, con.confrelid::regclass::text AS reftbl FROM pg_constraint con JOIN pg_class rel ON rel.oid=con.conrelid JOIN pg_namespace nsp ON nsp.oid=rel.relnamespace WHERE nsp.nspname=$1 AND rel.relname='hazards'",
    [SCHEMA]
  );
  assert.strictEqual(con.rows.filter(r => r.contype === 'c').length, 0, 'hazards 不应有任何 CHECK 约束');
  const fks = con.rows.filter(r => r.contype === 'f');
  assert.strictEqual(fks.length, 2, 'hazards 应恰有 2 个外键（checker_id/fixer_id）');
  assert.ok(fks.every(f => f.reftbl === T_EMP && f.confdeltype === 'n'), '两个 FK 应指向夹具 employee 且 ON DELETE SET NULL');

  // FK 实际生效验证：ON DELETE SET NULL
  await pool.query(`INSERT INTO ${T_HZ} (description, status, checker_id, fixer_id) VALUES ('fk-test', 'discovered', 77, 77)`);
  await pool.query(`DELETE FROM ${T_EMP} WHERE id = 77`);
  const afterFk = await pool.query(`SELECT checker_id, fixer_id FROM ${T_HZ} WHERE description='fk-test'`);
  assert.strictEqual(afterFk.rows[0].checker_id, null);
  assert.strictEqual(afterFk.rows[0].fixer_id, null);
  await pool.query(`TRUNCATE ${T_HZ}`);

  // 顺序敏感探针：若 base 表未先建、增量先加 VARCHAR(255)，后续 IF NOT EXISTS VARCHAR(128) 不会改回
  const T_PROBE = `${SCHEMA}.hazards_order_probe`;
  await pool.query(`CREATE TABLE ${T_PROBE} (id BIGSERIAL PRIMARY KEY, description TEXT NOT NULL)`);
  await pool.query(`ALTER TABLE ${T_PROBE} ADD COLUMN IF NOT EXISTS location VARCHAR(255)`);
  await pool.query(`ALTER TABLE ${T_PROBE} ADD COLUMN IF NOT EXISTS location VARCHAR(128)`);
  const pr = await pool.query("SELECT character_maximum_length FROM information_schema.columns WHERE table_schema=$1 AND table_name='hazards_order_probe' AND column_name='location'", [SCHEMA]);
  assert.strictEqual(pr.rows[0].character_maximum_length, 255, '证明 IF NOT EXISTS 不改既有列类型，执行顺序决定宽度漂移');
  await pool.query(`DROP TABLE ${T_PROBE}`);

  return `base 21 + 增量新列 25 = 46 列实测通过；location=128、responsible_dept=64；CHECK=0、FK=2(SET NULL 生效)`;
});

// ---------------------------------------------------------------- 04
check('hazard_record 临时 schema 实建 DDL 推导 42 列与部分唯一索引', async () => {
  await pool.query(`CREATE TABLE ${T_HR} (\n  ${HR_BASE_COLS.join(',\n  ')}\n)`);
  const baseCnt = await pool.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema=$1 AND table_name='hazard_record'", [SCHEMA]);
  assert.strictEqual(baseCnt.rows[0].n, 32, 'hazard_record v64 base 应为 32 列');

  for (const def of [...HR_V65_ALTERS, ...HR_V66_ALTERS]) {
    await pool.query(`ALTER TABLE ${T_HR} ADD COLUMN IF NOT EXISTS ${def}`);
  }

  const idxSqls = [
    `CREATE UNIQUE INDEX uk_hazard_record_code ON ${T_HR} (hazard_code) WHERE is_deleted = false`,
    `CREATE INDEX idx_hazard_record_task ON ${T_HR} (task_id) WHERE is_deleted = false`,
    `CREATE INDEX idx_hazard_record_record ON ${T_HR} (record_id) WHERE record_id IS NOT NULL AND is_deleted = false`,
    `CREATE INDEX idx_hazard_record_employee ON ${T_HR} (employee_id) WHERE is_deleted = false`,
    `CREATE INDEX idx_hazard_record_department ON ${T_HR} (department_id) WHERE department_id IS NOT NULL AND is_deleted = false`,
    `CREATE INDEX idx_hazard_record_position ON ${T_HR} (position_id) WHERE position_id IS NOT NULL AND is_deleted = false`,
    `CREATE INDEX idx_hazard_record_level ON ${T_HR} (hazard_level) WHERE is_deleted = false`,
    `CREATE INDEX idx_hazard_record_category ON ${T_HR} (hazard_category) WHERE is_deleted = false`,
    `CREATE INDEX idx_hazard_record_responsible ON ${T_HR} (responsible_id) WHERE is_deleted = false`,
    `CREATE INDEX idx_hazard_record_status ON ${T_HR} (status) WHERE is_deleted = false`,
    `CREATE INDEX idx_hazard_record_review_status ON ${T_HR} (review_status) WHERE review_status IS NOT NULL AND is_deleted = false`,
    `CREATE INDEX idx_hazard_record_deadline ON ${T_HR} (deadline_date) WHERE deadline_date IS NOT NULL AND is_deleted = false`,
    `CREATE INDEX idx_hazard_record_closed ON ${T_HR} (is_closed) WHERE is_closed = false AND is_deleted = false`,
    `CREATE INDEX idx_hazard_record_source_type ON ${T_HR} (source_type) WHERE source_type IS NOT NULL AND is_deleted = false`,
    `CREATE INDEX idx_hazard_record_source_id ON ${T_HR} (source_id) WHERE source_id IS NOT NULL AND is_deleted = false`,
    `CREATE INDEX idx_hazard_record_confirmed_by ON ${T_HR} (confirmed_by) WHERE confirmed_by IS NOT NULL AND is_deleted = false`,
  ];
  for (const s of idxSqls) await pool.query(s);

  const colR = await pool.query("SELECT column_name, character_maximum_length, is_nullable, column_default FROM information_schema.columns WHERE table_schema=$1 AND table_name='hazard_record'", [SCHEMA]);
  assert.strictEqual(colR.rows.length, 42, `hazard_record 推导后应为 42 列，实际 ${colR.rows.length}`);
  assert.deepStrictEqual(colR.rows.map(r => r.column_name).sort(), EXPECTED_HR_NAMES.slice().sort());
  const by = Object.fromEntries(colR.rows.map(r => [r.column_name, r]));
  assert.strictEqual(by.hazard_type.character_maximum_length, 64, 'hazard_type 应保持 v64 VARCHAR(64)，v66 VARCHAR(32) no-op');
  assert.strictEqual(by.hazard_code.is_nullable, 'NO', 'hazard_code 应保持 NOT NULL（v66 重述不生效）');
  assert.strictEqual(by.responsible_id.is_nullable, 'NO');
  assert.strictEqual(by.deadline_date.is_nullable, 'NO');
  assert.strictEqual(by.status.is_nullable, 'NO');
  assert.ok(String(by.status.column_default).includes('open'));
  assert.ok(String(by.review_status.column_default).includes('pending'));
  assert.strictEqual(by.is_closed.is_nullable, 'NO');
  assert.strictEqual(by.is_closed.column_default, 'false');

  const con = await pool.query(
    "SELECT con.contype FROM pg_constraint con JOIN pg_class rel ON rel.oid=con.conrelid JOIN pg_namespace nsp ON nsp.oid=rel.relnamespace WHERE nsp.nspname=$1 AND rel.relname='hazard_record'",
    [SCHEMA]
  );
  assert.strictEqual(con.rows.filter(r => r.contype === 'f').length, 0, 'hazard_record 不应有 FK');
  assert.strictEqual(con.rows.filter(r => r.contype === 'c').length, 0, 'hazard_record 不应有 CHECK');

  const idx = await pool.query("SELECT indexdef FROM pg_indexes WHERE schemaname=$1 AND tablename='hazard_record' AND indexname='uk_hazard_record_code'", [SCHEMA]);
  assert.strictEqual(idx.rows.length, 1);
  assert.ok(idx.rows[0].indexdef.includes('UNIQUE INDEX') && /WHERE\s*\(?\s*is_deleted\s*=\s*false\s*\)?/.test(idx.rows[0].indexdef), `uk 索引应为部分唯一索引：${idx.rows[0].indexdef}`);

  // 部分唯一索引实测：软删行不占编码唯一名额，未软删同编码冲突 23505
  const insBase = `(hazard_code, task_id, employee_id, hazard_category, responsible_id, deadline_date, description, is_deleted) VALUES ('UK-TEST', 1, 1001, 'safety', 1002, '2026-12-31', 'uk', `;
  await pool.query(`INSERT INTO ${T_HR} ${insBase}true)`);
  await pool.query(`INSERT INTO ${T_HR} ${insBase}false)`);
  let dupErr = null;
  try {
    await pool.query(`INSERT INTO ${T_HR} ${insBase}false)`);
  } catch (e) { dupErr = e; }
  assert.ok(dupErr && dupErr.code === '23505', `同编码未软删应报 23505，实际：${dupErr && dupErr.code}`);
  await pool.query(`TRUNCATE ${T_HR}`);

  return `v64 base 32 + v65 4 + v66 新 6 = 42 列实测通过；hazard_type 保持 64、hazard_code 保持 NOT NULL；FK=0、CHECK=0；部分唯一索引 23505 验证通过`;
});

// ---------------------------------------------------------------- 05
check('字段交集/差集与 14 公共列一致性矩阵实测', async () => {
  const q = async (t) => (await pool.query("SELECT column_name, data_type, character_maximum_length, is_nullable, column_default FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2", [SCHEMA, t])).rows;
  const hz = await q('hazards');
  const hr = await q('hazard_record');
  const hzSet = new Set(hz.map(r => r.column_name));
  const hrSet = new Set(hr.map(r => r.column_name));
  const inter = [...hzSet].filter(n => hrSet.has(n)).sort();
  assert.strictEqual(inter.length, 14);
  assert.deepStrictEqual(inter, EXPECTED_COMMON.slice().sort());
  const hzOnly = [...hzSet].filter(n => !hrSet.has(n));
  const hrOnly = [...hrSet].filter(n => !hzSet.has(n));
  assert.strictEqual(hzOnly.length, 32);
  assert.strictEqual(hrOnly.length, 28);
  assert.ok(hzOnly.includes('township') && hrOnly.includes('hazard_code') && hrOnly.includes('source_type'));

  const hm = new Map(hz.map(r => [r.column_name, r]));
  const rm = new Map(hr.map(r => [r.column_name, r]));
  const tnDiff = [];
  const strictLive = [];
  for (const n of inter) {
    const a = hm.get(n), b = rm.get(n);
    const sameTN = a.data_type === b.data_type && a.character_maximum_length === b.character_maximum_length && a.is_nullable === b.is_nullable;
    if (!sameTN) tnDiff.push(n);
    if (sameTN && a.column_default === b.column_default) strictLive.push(n);
  }
  assert.deepStrictEqual(tnDiff.sort(), ['deadline_date', 'hazard_category', 'hazard_level', 'responsible_id', 'status']);
  assert.strictEqual(tnDiff.length, 5);
  assert.strictEqual(inter.length - tnDiff.length, 9);
  assert.deepStrictEqual(strictLive.sort(), ['description', 'hazard_type', 'is_deleted', 'location', 'review_date', 'reviewer_id']);
  return `公共 14 / hazards 独有 32 / hr 独有 28；类型或可空硬差异 5 个（${tnDiff.join(',')}），类型可空一致 9 个（live 默认值字面全同 6 个）`;
});

// ---------------------------------------------------------------- 06
check('跨表字段映射 SQL 可行性与有损性实测', async () => {
  await pool.query(`TRUNCATE ${T_HZ}, ${T_HR} RESTART IDENTITY`);
  const hzRows = [
    [1, 'discovered', '2026-12-10', 30, 'inspection_record:9001', 'HZ-1 桥接标记样本', false],
    [2, 'processing', '2026-12-11', 30, null, 'HZ-2', false],
    [3, 'pending_review', '2026-12-01', 30, null, 'HZ-3', false],
    [4, 'closed', '2026-11-01', 30, null, 'HZ-4', false],
    [5, '未完成', '2026-11-01', 30, null, 'HZ-5 legacy 未完成', false],
    [6, '已完成', '2026-10-01', 30, null, 'HZ-6 legacy 已完成', false],
    [7, null, null, 30, null, 'HZ-7 NULL 状态与日期', false],
    [8, 'closed', '2026-10-01', 30, null, 'HZ-8 软删', true],
  ];
  for (const r of hzRows) {
    await pool.query(`INSERT INTO ${T_HZ} (id, status, hazard_date, deadline_days, hazard_source, description, is_deleted) VALUES ($1,$2,$3,$4,$5,$6,$7)`, r);
  }
  const hrRows = [
    [1, 'HR-001', 'open', 'pending', false],
    [2, 'HR-002', 'in_progress', 'pending', false],
    [3, 'HR-003', 'pending_review', 'pending', false],
    [4, 'HR-004', 'closed', 'passed', true],
    [5, 'HR-005', 'closed', 'pending', false], // createReview pass 只改 status 不改 is_closed 的发散样本
    [6, 'HR-006', 'rejected', 'failed', false], // 驳回态在四态中无无损落点
    [7, 'HR-007', 'processing', 'pending', false], // createTask 写入非 VALID_HAZARD_STATUSES 词表
    [8, 'HR-008', 'open', 'pending', true], // 软删
  ];
  for (const r of hrRows) {
    await pool.query(
      `INSERT INTO ${T_HR} (id, hazard_code, task_id, record_id, employee_id, department_id, hazard_category, responsible_id, deadline_date, status, review_status, is_closed, source_type, source_id, description, is_deleted)
       VALUES ($1, $2, 501, $8, 1001, 4056, 'safety', 1002, '2026-12-20', $3, $4, $5, 'inspection', $8, $6, $7)`,
      [r[0], r[1], r[2], r[3], r[4], `${r[1]} 样本`, r[0] === 8, 9000 + r[0]]
    );
  }

  const hzLive = (await pool.query(`SELECT count(*)::int n FROM ${T_HZ} WHERE is_deleted=false`)).rows[0].n;
  const hrLive = (await pool.query(`SELECT count(*)::int n FROM ${T_HR} WHERE is_deleted=false`)).rows[0].n;
  assert.strictEqual(hzLive, 7);
  assert.strictEqual(hrLive, 7);

  // 主键碰撞：7 对活行 id 完全相同但描述完全不同
  const col = await pool.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE h.description <> r.description)::int AS diff_desc FROM ${T_HZ} h JOIN ${T_HR} r ON h.id = r.id WHERE h.is_deleted=false AND r.is_deleted=false`);
  assert.strictEqual(col.rows[0].n, 7);
  assert.strictEqual(col.rows[0].diff_desc, 7, '两表同 id 是不同业务实体（裸 id JOIN 必张冠李戴）');

  // R04 四态过滤对 legacy 不可见
  const fourState = (await pool.query(`SELECT count(*)::int n FROM ${T_HZ} WHERE is_deleted=false AND status IN ('discovered','processing','pending_review','closed')`)).rows[0].n;
  assert.strictEqual(fourState, 4, 'hazards 7 条活行中仅 4 条命中四态精确过滤（另 2 中文 + 1 NULL）');
  const rawClosed = (await pool.query(`SELECT count(*)::int n FROM ${T_HZ} WHERE is_deleted=false AND status='closed'`)).rows[0].n;
  assert.strictEqual(rawClosed, 1);

  // 规范统一只读投影（带 ID 命名空间 + 状态归一）执行可行且有损点可量化
  const unionSql = `
    SELECT 'haz:' || h.id AS unified_id, 'hazards' AS origin_table, h.id AS src_id, h.status::text AS src_status,
           CASE WHEN h.status IN ('closed','已完成','已整改','已验收','已关闭','completed') THEN 'closed'
                WHEN h.status IN ('processing','处理中','整改中') THEN 'processing'
                WHEN h.status IN ('pending_review','待复查') THEN 'pending_review'
                ELSE 'discovered' END AS mapped_status,
           COALESCE(h.deadline_date, h.deadline, (h.hazard_date + (COALESCE(h.deadline_days,30) || ' days')::interval)::date) AS mapped_deadline
    FROM ${T_HZ} h WHERE h.is_deleted = false
    UNION ALL
    SELECT 'hr:' || r.id AS unified_id, 'hazard_record' AS origin_table, r.id AS src_id, r.status::text AS src_status,
           CASE WHEN r.status = 'closed' THEN 'closed'
                WHEN r.status IN ('in_progress','processing','confirmed') THEN 'processing'
                WHEN r.status = 'pending_review' THEN 'pending_review'
                WHEN r.status = 'open' THEN 'discovered'
                WHEN r.status = 'rejected' THEN 'processing'
                ELSE 'discovered' END AS mapped_status,
           r.deadline_date AS mapped_deadline
    FROM ${T_HR} r WHERE r.is_deleted = false
  `;
  const u = await pool.query(`SELECT * FROM (${unionSql}) u`);
  assert.strictEqual(u.rows.length, 14);
  assert.strictEqual(new Set(u.rows.map(r => r.unified_id)).size, 14, '加命名空间前缀后 14 行 ID 全部唯一');
  const rejRow = u.rows.find(r => r.origin_table === 'hazard_record' && r.src_status === 'rejected');
  assert.ok(rejRow && !['discovered', 'processing', 'pending_review', 'closed'].includes(rejRow.src_status) && rejRow.mapped_status === 'processing', 'rejected 在四态投影中被有损折叠为 processing');
  const hzClosedNorm = u.rows.filter(r => r.origin_table === 'hazards' && r.mapped_status === 'closed').length;
  assert.strictEqual(hzClosedNorm, 2, '归一后 hazards closed 为 2（closed 1 + 已完成 1），比精确 status=closed 多 1');

  // hr 的 status='closed' 与 is_closed=true 发散实测
  const diverge = (await pool.query(`SELECT count(*)::int n FROM ${T_HR} WHERE is_deleted=false AND ((status='closed') <> is_closed)`)).rows[0].n;
  assert.strictEqual(diverge, 1, 'hr id=5 status=closed 但 is_closed=false 发散可入库');
  const hrClosedStatus = (await pool.query(`SELECT count(*)::int n FROM ${T_HR} WHERE is_deleted=false AND status='closed'`)).rows[0].n;
  const hrClosedFlag = (await pool.query(`SELECT count(*)::int n FROM ${T_HR} WHERE is_deleted=false AND is_closed=true`)).rows[0].n;
  assert.strictEqual(hrClosedStatus, 2);
  assert.strictEqual(hrClosedFlag, 1);

  // bridge 溯源标记 SQL 命中与 dept 跨域、NULL hazard_date 日期过滤失明实证
  const marker = await pool.query(`SELECT h.id AS hz_id, substring(h.hazard_source from 'inspection_record:([0-9]+)')::bigint AS rec_id, r.id AS hr_id FROM ${T_HZ} h JOIN ${T_HR} r ON r.record_id = substring(h.hazard_source from 'inspection_record:([0-9]+)')::bigint AND r.is_deleted=false WHERE h.is_deleted=false AND h.hazard_source ~ '^inspection_record:[0-9]+$'`);
  assert.strictEqual(marker.rows.length, 1);
  assert.strictEqual(Number(marker.rows[0].rec_id), 9001);
  assert.strictEqual(Number(marker.rows[0].hr_id), 1);

  // 显式 ID 回填后必须重置序列（否则 nextval 从 1 重发导致 23505，实测已验证）
  await pool.query(`SELECT setval(pg_get_serial_sequence('${T_HZ}', 'id'), (SELECT MAX(id) FROM ${T_HZ}))`);
  await pool.query(`SELECT setval(pg_get_serial_sequence('${T_HR}', 'id'), (SELECT MAX(id) FROM ${T_HR}))`);

  // 模拟 bridge payload 直写 department_id 与缺省 hazard_date
  const simBridge = await pool.query(
    `INSERT INTO ${T_HZ} (description, status, responsible_dept_id, hazard_date, deadline_days, hazard_source)
     SELECT r.description, 'discovered', r.department_id, NULL, 8, 'inspection_record:' || r.record_id FROM ${T_HR} r WHERE r.id = 2 RETURNING id, hazard_date, responsible_dept_id`
  );
  assert.strictEqual(simBridge.rows[0].hazard_date, null);
  assert.strictEqual(Number(simBridge.rows[0].responsible_dept_id), 4056);
  const inOrgScope = await pool.query(`SELECT $1::bigint = ANY($2::bigint[]) AS ok`, [Number(simBridge.rows[0].responsible_dept_id), [12, 34]]);
  assert.strictEqual(inOrgScope.rows[0].ok, false, 'department_id(4056) 直写 hse_org_unit 域后与 orgUnitIds 不匹配');
  const dateFiltered = await pool.query(`SELECT count(*)::int n FROM ${T_HZ} WHERE id = $1 AND is_deleted = false AND hazard_date >= $2 AND hazard_date <= $3`, [simBridge.rows[0].id, '2026-01-01', '2026-12-31']);
  assert.strictEqual(dateFiltered.rows[0].n, 0, 'hazard_date=NULL 的 bridge 行被 from/to 日期过滤漏掉');
  await pool.query(`DELETE FROM ${T_HZ} WHERE id = $1`, [simBridge.rows[0].id]);

  await pool.query(`TRUNCATE ${T_HZ}, ${T_HR}`);
  return `映射 SQL 14 行可执行；裸 id JOIN 7 对全碰撞；rejected 有损折叠；hr closed 状态(2)≠is_closed(1)；bridge 标记可溯源但 NULL hazard_date 逃过日期过滤、dept 跨域失配`;
});

// ---------------------------------------------------------------- 07
check('幽灵列与脏 INSERT 真实报错实证（SQLSTATE 断言）', async () => {
  await pool.query(`TRUNCATE ${T_HZ}, ${T_HR}`);
  const expectErr = async (sql, code, params = [], label = '') => {
    let err = null;
    try {
      await pool.query(sql, params);
    } catch (e) { err = e; }
    assert.ok(err, `预期 SQLSTATE ${code} 但执行成功：${label || sql}`);
    assert.strictEqual(err.code, code, `${label || sql} 预期 SQLSTATE ${code}，实际 ${err.code}（${err.message}）`);
    return err.message;
  };

  // 42703：两表幽灵列（必须在任何补列 ALTER 之前验证！）
  await expectErr(`SELECT org_unit_id FROM ${T_HZ} LIMIT 1`, '42703', [], 'hazards.org_unit_id');
  await expectErr(`SELECT count(*)::int AS total FROM ${T_HZ} WHERE reporter_employee_id = $1`, '42703', [1], 'hazards.reporter_employee_id (pgMetrics)');
  await expectErr(`SELECT id, title, description, level, status, area, category, reporter_name, created_at, rectification_deadline FROM ${T_HZ} WHERE id = $1`, '42703', [1], 'aiEnhancedService 三幽灵列');
  await expectErr(`SELECT id, title, level, created_at AS time, status FROM ${T_HZ}`, '42703', [], 'dashboard.js:495 title');
  await expectErr(
    `INSERT INTO ${T_HZ} (hazard_title, hazard_type, risk_level, status, hazard_date, location, dept, discovered_by, description, is_demo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,false)`,
    '42703', ['t', '设备设施', '一般', '已整改', '2026-12-01', 'loc', 'dept', '张三', 'desc'], 'demo-data INSERT 三幽灵列'
  );
  const afterFailedIns = (await pool.query(`SELECT count(*)::int n FROM ${T_HZ}`)).rows[0].n;
  assert.strictEqual(afterFailedIns, 0, '失败 INSERT 不得残留半行数据');
  await expectErr(`SELECT h.inspector_id, h.check_date FROM ${T_HR} h LIMIT 1`, '42703', [], 'warningCenter h.inspector_id & h.check_date');
  await expectErr(`SELECT i.inspector_id, i.discover_date FROM ${T_HR} i LIMIT 1`, '42703', [], 'executiveCockpit i.inspector_id & discover_date');
  await expectErr(`CREATE INDEX idx_perf_deadline_test ON ${T_HZ} (rectification_deadline, status)`, '42703', [], 'performance_indexes.sql rectification_deadline 索引');

  // 23502：NOT NULL 违约（自动创建 hazard_responsible_id 未传 → null）
  await expectErr(
    `INSERT INTO ${T_HR} (hazard_code, task_id, employee_id, hazard_category, description, deadline_date, status) VALUES ('HR-NO-RESP', 1, 1001, 'safety', 'omit responsible_id', '2026-12-31', 'open')`,
    '23502', [], 'hr 省略 responsible_id'
  );
  await expectErr(
    `INSERT INTO ${T_HR} (hazard_code, task_id, employee_id, hazard_category, description, responsible_id, deadline_date, status) VALUES ('HR-NULL-RESP', 1, 1001, 'safety', 'null responsible_id', $1, '2026-12-31', 'open')`,
    '23502', [null], 'hr 显式传 null responsible_id（自动创建路径）'
  );

  // 22001：item_category(64) 塞入 hazard_category(32) 超长
  await expectErr(
    `INSERT INTO ${T_HR} (hazard_code, task_id, employee_id, hazard_category, description, responsible_id, deadline_date, status) VALUES ('HR-LONG-CAT', 1, 1001, $1, 'long category', 1002, '2026-12-31', 'open')`,
    '22001', ['x'.repeat(40)], 'hazard_category VARCHAR(32) 截断'
  );

  // 无 CHECK → 词表外脏值可以真实入库！
  await pool.query(`INSERT INTO ${T_HR} (hazard_code, task_id, employee_id, hazard_category, responsible_id, deadline_date, status, review_status, description) VALUES ('HR-DIRTY', 1, 1001, '任意非白名单类别', 1002, '2026-12-31', 'confirmed', 'rejected', '词表漂移样本')`);
  const dirtyHr = await pool.query(`SELECT status, review_status, hazard_category FROM ${T_HR} WHERE hazard_code='HR-DIRTY'`);
  assert.strictEqual(dirtyHr.rows[0].status, 'confirmed');
  assert.strictEqual(dirtyHr.rows[0].review_status, 'rejected');
  assert.strictEqual(dirtyHr.rows[0].hazard_category, '任意非白名单类别');

  await pool.query(`INSERT INTO ${T_HZ} (description, status, review_result) VALUES ('haz dirty vocab', '已逾期', 'partial')`);
  const dirtyHz = await pool.query(`SELECT status, review_result FROM ${T_HZ} WHERE description='haz dirty vocab'`);
  assert.strictEqual(dirtyHz.rows[0].status, '已逾期', 'DDL 注释与 v_hazard_pending 的已逾期可入库，但 LEGACY_STATUS_READ_ONLY 并不认识它');
  assert.strictEqual(dirtyHz.rows[0].review_result, 'partial');
  await pool.query(`TRUNCATE ${T_HZ}, ${T_HR}`);

  // 最后再补列证明报错确由缺列引起（补完再删回，保持 46/42 供第 12 项核验）
  await pool.query(`ALTER TABLE ${T_HZ} ADD COLUMN org_unit_id BIGINT`);
  await pool.query(`ALTER TABLE ${T_HR} ADD COLUMN inspector_id BIGINT, ADD COLUMN check_date DATE, ADD COLUMN discover_date DATE`);
  await pool.query(`SELECT org_unit_id FROM ${T_HZ} LIMIT 1`);
  await pool.query(`SELECT h.inspector_id, h.check_date FROM ${T_HR} h LIMIT 1`);
  await pool.query(`SELECT i.inspector_id, i.discover_date FROM ${T_HR} i LIMIT 1`);
  await pool.query(`ALTER TABLE ${T_HZ} DROP COLUMN org_unit_id`);
  await pool.query(`ALTER TABLE ${T_HR} DROP COLUMN inspector_id, DROP COLUMN check_date, DROP COLUMN discover_date`);

  return `42703×8（含索引幽灵列）、23502×2、22001×1 全部精确命中 SQLSTATE；无 CHECK 使 status='confirmed'/review_status='rejected'/'已逾期' 真实入库；补列后查询恢复并已还原 46/42`;
});

// ---------------------------------------------------------------- 08
check('静态断言 — hazards DDL、状态机权威源与桥接映射', async () => {
  const u = readRel('sql/unified_schema.sql');
  const im = readRel('scripts/import_schema.sql');
  const uBlock = u.match(/CREATE TABLE IF NOT EXISTS hazards \([\s\S]*?\n\);/);
  const imBlock = im.match(/CREATE TABLE IF NOT EXISTS hazards \([\s\S]*?\n\);/);
  assert.ok(uBlock && imBlock, '两处 PG base CREATE hazards 应存在');
  assert.strictEqual(uBlock[0], imBlock[0], 'unified_schema.sql 与 import_schema.sql base 建表块逐字一致');
  assertRe('sql/unified_schema.sql', /township\s+VARCHAR\(32\)/);
  assertRe('sql/unified_schema.sql', /status\s+VARCHAR\(16\)\s+DEFAULT '未完成'/);
  assertInc('sql/unified_schema.sql', 'idx_haz_township');
  assertInc('sql/unified_schema.sql', 'v_hazard_pending');
  assertInc('sql/unified_schema.sql', "status IN ('未完成', '整改中', '已逾期')");
  assertInc('sql/unified_schema.sql', '已逾期');

  assertInc('server/migrate-hazard-fields.js', "['responsible_dept', 'VARCHAR(128)']");
  assertRe('server/migrate-hazard-fields.js', /\['hazard_source',\s*"VARCHAR\(64\) DEFAULT 'daily_check'"\]/);
  assertInc('server/migrate-hazard-fields.js', "['responsible_dept_id', 'BIGINT']");

  assertInc('server/services/hazardService.js', 'ALTER TABLE IF EXISTS hazards ADD COLUMN IF NOT EXISTS finder_id BIGINT');
  assertInc('server/services/hazardService.js', 'deadline_days INT DEFAULT 30');
  assertInc('server/services/hazardService.js', 'location VARCHAR(255)');
  assertInc('server/services/hazardService.js', 'WHERE id = $1 AND is_deleted = false AND status = $2');
  assertInc('server/services/hazardService.js', '[params.id, HAZARD_STATUS.DISCOVERED, ...scoped.params]');
  assertInc('server/services/hazardService.js', 'reviewer_id = $1');
  assertInc('server/services/hazardService.js', '[actor.id, reviewResult, reviewDate || null, params.id]');
  assertInc('server/services/hazardService.js', 'REVIEW_PASS');
  assertInc('server/services/hazardService.js', 'b.deadlineDays || b.deadline_days || 30');
  assertInc('server/services/hazardService.js', 'const hazardDate = b.checkDate || b.hazard_date || null');

  const vocab = require(p('server/services/hazardStatusVocab.js'));
  assert.deepStrictEqual(Object.values(vocab.HAZARD_STATUS), ['discovered', 'processing', 'pending_review', 'closed']);
  assert.strictEqual(Object.keys(vocab.LEGACY_STATUS_READ_ONLY).length, 11);
  assert.strictEqual(vocab.toCanonicalStatus('已完成'), 'closed');
  assert.strictEqual(vocab.toCanonicalStatus('已逾期'), '已逾期', '已逾期不在只读归一词表，原样漏出');
  assert.strictEqual(vocab.statusValuesOf('discovered').includes('已逾期'), false);

  const rule = JSON.parse(readRel('server/config/hseRules/hazard-rule.json'));
  assert.deepStrictEqual(rule.hazardSources.map(s => s.code), ['daily_check', 'special_inspection', 'comprehensive_inspection', 'risk_derived', 'employee_report', 'supervisor_notice', 'accident_derived', 'other']);
  let transitions = null;
  (function findTr(obj) {
    if (!obj || typeof obj !== 'object' || transitions) return;
    if (Array.isArray(obj.transitions)) { transitions = obj.transitions; return; }
    for (const v of Object.values(obj)) findTr(v);
  })(rule);
  assert.ok(Array.isArray(transitions));
  assert.ok(transitions.some(t => t.action === 'assign' && t.to === 'assigned'));
  assert.ok(transitions.some(t => t.action === 'reopen' && t.from === 'closed' && t.to === 'discovered'));
  assert.ok(transitions.some(t => t.action === 'reviewPass' && t.from === 'pending_review' && t.to === 'closed'));

  assertInc('server/services/riskControlService.js', "const status = '未完成'");
  assertInc('server/services/riskControlService.js', 'INSERT INTO hazards');
  assertInc('server/services/riskControlService.js', 'risk_hazard_links');

  assertInc('server/services/importShared.js', "targetTable: 'hazards'");
  assertInc('server/services/importShared.js', "'是': '已完成'");
  assertInc('server/services/importShared.js', "'否': '未完成'");
  assertInc('server/services/importShared.js', "conflictKey: 'description'");
  assertInc('server/services/importExcelService.js', 'toUpdate.push(buildWriteItem(row, { id: existing.id');

  assertInc('server/routes/demo-data.js', 'hazard_title, hazard_type, risk_level, status, hazard_date,');
  assertInc('server/routes/demo-data.js', 'location, dept, discovered_by, description, is_demo');
  assertInc('server/routes/demo-data.js', "['已整改', '整改中', '待复查', '已发现']");

  assertInc('server/sql/pending-approval/20261204_hazard_inspection_link.sql', 'EXTERNAL_APPROVAL_REQUIRED');
  assertInc('server/sql/pending-approval/20261204_hazard_inspection_link.sql', 'hazard_record_id');
  assertInc('server/sql/pending-approval/20261204_hazard_inspection_link.sql', 'uq_hazards_hazard_record_alive');
  assertNotInc('server/sql/pending-approval/20261204_hazard_inspection_link.sql', 'FOREIGN KEY');
  assertInc('server/sql/performance_indexes.sql', 'rectification_deadline');

  // bridge 载荷与 department 不可补写结构化证明
  const br = readRel('server/services/inspectionHazardBridgeService.js');
  const payloadBlock = blockBetween(br, 'const payload = {', 'const created = await hazardService.create(payload, req);');
  assert.ok(!payloadBlock.includes('hazardDate') && !payloadBlock.includes('checkDate'), 'bridge payload 不传 hazardDate/checkDate → 正式隐患 hazard_date=NULL');
  assert.ok(!payloadBlock.includes('finderId'), 'bridge payload 不传 finderId → 正式隐患 finder_id=NULL');
  assert.ok(payloadBlock.includes('responsibleDeptId: hr.department_id') && payloadBlock.includes('deadlineDays: daysUntil(hr.deadline_date)') && payloadBlock.includes('hazardSource: sourceMarker(hr.record_id)'));
  assertInc('server/services/inspectionHazardBridgeService.js', 'if (!hr.department_id)');
  assertInc('server/services/inspectionHazardBridgeService.js', 'if (!hr.record_id)');

  const ics = readRel('server/services/inspectionCenterService.js');
  const updFn = ics.slice(ics.indexOf('async function updateHazardRecord'), ics.indexOf('// PUT /hazard-records/:id/assign'));
  assert.ok(updFn.includes("hazard_category: 'hazard_category'"), '应正确定位 updateHazardRecord 函数体');
  const mappingsBlock = blockBetween(updFn, 'const mappings = {', 'for (const [key, col] of Object.entries(mappings))');
  assert.ok(!mappingsBlock.includes('department_id'), 'updateHazardRecord 白名单不含 department_id → 「请先补齐」无任何 API 入口');
  assert.ok(!mappingsBlock.includes('confirmed_by') && mappingsBlock.includes('review_status'), 'PUT 不可写 confirmed_by 但可绕过状态机直写 review_status');

  return `base 同源一致、IF NOT EXISTS 重述 no-op、四态/LEGACY(11 词不含已逾期)、rule.json 8 来源(含 assigned/expired/reopen)、bridge 缺 hazardDate/finderId 及 department_id 不可补全均验证`;
});

// ---------------------------------------------------------------- 09
check('静态断言 — hazard_record DDL、三词表与幻影列引用源', async () => {
  const v64 = readRel('server/sql/hse_employee_master_v64_extension.sql');
  assertRe('server/sql/hse_employee_master_v64_extension.sql', /status\s+VARCHAR\(20\) NOT NULL DEFAULT 'open'/);
  assertRe('server/sql/hse_employee_master_v64_extension.sql', /review_status\s+VARCHAR\(20\) DEFAULT 'pending'/);
  assertInc('server/sql/hse_employee_master_v64_extension.sql', 'uk_hazard_record_code');
  const createBlock = v64.match(/CREATE TABLE IF NOT EXISTS hazard_record \([\s\S]*?\n\);/);
  assert.ok(createBlock);
  assert.ok(!createBlock[0].includes('FOREIGN KEY') && !createBlock[0].includes('REFERENCES') && !createBlock[0].includes('CHECK'), 'v64 CREATE 块不得有 FK/CHECK');

  for (const n of ['source_type', 'source_id', 'confirmed_by', 'confirmed_at', 'inspection/report/audit/external/other', '确认人ID（关联employee.id）']) {
    assertInc('server/sql/hse_employee_master_v65_extension.sql', n);
  }
  const v66 = readRel('server/sql/hse_employee_master_v66_extension.sql');
  for (const n of ['hazard_title', 'hazard_description', 'ai_suggestions', 'hazard_type VARCHAR(32)']) assert.ok(v66.includes(n), `v66 缺少 ${n}`);
  assert.ok(!v66.includes('close_reason'), 'v66 不得含 close_reason');

  // 全量可执行 SQL（排除 pending-approval 与 _migration_backups）扫描
  const sqlFiles = walkFiles(p('server/sql'), (name, full) => name.endsWith('.sql') && !name.includes('.bak') && !full.includes('pending-approval') && !full.includes('_migration_backups'));
  assert.ok(sqlFiles.length > 10);
  for (const f of sqlFiles) {
    const t = fs.readFileSync(f, 'utf8');
    assert.ok(!/ALTER\s+TABLE\s+(IF\s+EXISTS\s+)?(public\.)?hazard_record[\s\S]{0,200}close_reason/i.test(t), `可执行 SQL 不应给 hazard_record 加 close_reason：${f}`);
    assert.ok(!/CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?(hazard_rectifications|hazard_reviews)\b/i.test(t), `P3-03 目标表应为纯设计稿（不可执行 SQL 出现建表）：${f}`);
    assert.ok(!t.includes('related_hazard_id'), `可执行 SQL 不应含 accidents.related_hazard_id：${f}`);
  }
  if (fs.existsSync(p('sprint5.5-design-document.md'))) {
    assertInc('sprint5.5-design-document.md', 'close_reason');
    assertInc('sprint5.5-design-document.md', 'reject_reason');
  }

  assertInc('server/services/inspectionCenterService.js', "VALID_HAZARD_STATUSES = ['open', 'in_progress', 'pending_review', 'closed', 'rejected']");
  assertInc('server/services/inspectionCenterService.js', "VALID_HAZARD_CATEGORIES = ['safety', 'health', 'environment', 'fire', 'equipment', 'process', 'behavior']");
  assertInc('server/services/inspectionCenterService.js', "status = CASE WHEN $4 THEN 'closed' WHEN $6 = 'failed' THEN 'in_progress'");
  assertInc('server/services/inspectionCenterService.js', 'LEFT JOIN employee rev ON hr.reviewer_id = rev.id');
  assertInc('server/services/inspectionCenterService.js', "['open', 'in_progress', 'processing', 'confirmed']");

  assertInc('server/services/hazardRectificationService.js', "status = 'pending'");
  assertInc('server/services/hazardRectificationService.js', "SET status = 'closed', updated_at = NOW() WHERE id = $1");
  assertInc('server/services/hazardRectificationService.js', 'LEFT JOIN department d ON hr.department_id = d.id');
  assertInc('server/services/hazardRectificationService.js', 'rectificationId: result.rows[0].id, hazardId, responsiblePersonId: responsible_id');

  assertInc('server/services/warningCenterService.js', 'h.inspector_id');
  assertInc('server/services/warningCenterService.js', 'h.check_date');
  assertInc('server/services/warningCenterService.js', 'WR-MGT-001');
  assertInc('server/services/executiveCockpitService.js', 'i.inspector_id');
  assertInc('server/services/executiveCockpitService.js', 'discover_date');
  assertInc('server/services/executiveCockpitService.js', 'rt.created_by = e.employee_name');

  return `v64 32 列零 FK/CHECK、v65/v66 增量与 no-op、close_reason/hazard_rectifications 仅设计稿、三套状态与 review 词表、幽灵列引用源均核实`;
});

// ---------------------------------------------------------------- 10
check('静态断言 — Outbox、桥接与跨模块消费边界', async () => {
  assertInc('server/constants/r03Contracts.js', "hazard: 'hazards'");
  assertInc('server/constants/r03Contracts.js', 'AGGREGATE_TABLE_MAP');
  assertNotInc('server/constants/r03Contracts.js', "hazard: 'hazard_record'");

  const r03SqlFiles = walkFiles(p('server/db'), n => n === '001_r03_core_tables.sql');
  assert.ok(r03SqlFiles.length >= 1, '应找到 001_r03_core_tables.sql');
  const lines = fs.readFileSync(r03SqlFiles[0], 'utf8').split(/\r?\n/);
  const checkLine = lines.find(l => l.includes('pg_table') && l.includes('CHECK'));
  assert.ok(checkLine && checkLine.includes("'hazards'") && !checkLine.includes('hazard_record'), `pg_table CHECK 白名单必须仅含 hazards：${checkLine}`);

  assertInc('server/services/inspectionHazardBridgeService.js', 'orgUnitIds.includes');
  assertInc('server/services/inspectionHazardBridgeService.js', "WHERE table_schema = 'public' AND table_name = 'hazards'");

  assertInc('server/routes/todos.js', "h.status != 'CLOSED'");
  assertInc('server/services/safetyOverviewService.js', 'FROM hazards');
  assertInc('server/services/safetyOverviewService.js', 'FROM hazard_record');
  assertInc('server/services/safetyOverviewService.js', "review_status = 'rejected'");
  assertInc('server/services/safetyOverviewService.js', 'org_unit_id IS NOT NULL');
  assertInc('server/services/safetyOverviewService.js', "status = 'processing'");

  assertInc('server/services/assessmentService.js', 'LEFT JOIN hazard_record i ON i.employee_id = e.id');
  assertInc('server/services/assessmentService.js', 'i.report_date');
  assertInc('server/services/hseAssessmentAnalysisService.js', 'LEFT JOIN hazard_record i ON i.employee_id = e.id');
  assertInc('server/services/hseAssessmentAnalysisService.js', 'i.report_date');
  assertInc('server/services/hseAssessmentAnalysisService.js', "AND status = '已完成'");
  assertInc('server/services/hseAssessmentAnalysisService.js', "AND status = '未完成'");

  assertInc('server/services/violationService.js', "excludedTables: Object.freeze(['hazard_record'])");
  assertInc('server/services/accidentService.js', "'related_hazard_id'");
  assertInc('server/services/accidentService.js', 'REQUIRED_SCHEMA');
  assertInc('server/services/accidentService.js', 'SCHEMA_NOT_READY');
  assertNotInc('server/schemas/accidents.js', 'related_hazard_id');

  assertInc('server/services/statisticsTrustService.js', 'statusValuesOf');
  assertInc('server/services/statisticsTrustService.js', 'responsible_dept_id');
  assertRe('server/services/employeeService.js', /checker_id\s*=\s*\$1\s+OR\s+fixer_id\s*=\s*\$1/);
  assertInc('server/services/hseRiskProfileService.js', 'SELECT COUNT(*) as responsible_count FROM hazard_record');
  assertInc('server/services/riskSnapshotService.js', 'FROM hazard_record WHERE is_deleted=false');

  // 整改任务域超期事件被映射到 Model C 的 hse_rectifications 表（跨域 ID 混用）
  assertInc('server/services/hazardRectificationService.js', 'assessmentEvent.EVENT_TYPES.HAZARD_OVERDUE');
  assertInc('server/services/assessmentEventService.js', "['hse_rectifications', payload.rectificationId]");

  // 命名错位铁证：常量名 HAZARD_RECORD_SELECT_SQL 实际查 public.hazards
  assertInc('server/services/attachmentService.js', "HAZARD_RECORD_SELECT_SQL = 'SELECT * FROM public.hazards WHERE id = $1'");

  return `Outbox AGGREGATE_TABLE_MAP/external_record_map 白名单仅 hazards；safetyOverview 并列双链；考核/风险画像/附件常量跨表错配与三违正向隔离边界均核实`;
});

// ---------------------------------------------------------------- 11
check('静态断言 — 只读接口、RBAC 与 PC/H5/小程序消费边界', async () => {
  const ph = readRel('server/r04-modules/t2-hazard/pgHazardRead.js');
  assert.ok(ph.includes('FROM public.hazards') && ph.includes('STATUS_RE') && ph.includes('is_deleted = false'));
  assert.ok(!/(?:FROM|JOIN)\s+(?:public\.)?hazard_record\b/i.test(ph), 'pgHazardRead SQL 不得读写 hazard_record');
  const selBlock = blockBetween(ph, 'const SELECT_COLS = `', '`');
  const selCols = selBlock.replace(/^const SELECT_COLS = `/, '').split(',').map(s => s.trim()).filter(Boolean);
  assert.strictEqual(selCols.length, 14, `pgHazardRead SELECT_COLS 应为 14 列，实际 ${selCols.length}`);
  for (const inc of ['hazard_type', 'risk_level', 'deadline_days']) assert.ok(selCols.includes(inc), `SELECT 含增量列 ${inc}（仅 base DDL 时 42703）`);
  assertInc('server/r04-modules/t2-hazard/pgHazardRead.js', 'legacy hazards 无 township 列');

  const base = require(p('server/r04-modules/repository/pgRepositoryBase.js'));
  const e42 = base.classifyPgError({ code: '42P01', message: 'relation does not exist' });
  assert.strictEqual(e42.code, 'STORAGE_NOT_PROVISIONED');
  assert.strictEqual(e42.httpStatus, 503);
  const e42703 = base.classifyPgError({ code: '42703', message: 'column does not exist' });
  assert.strictEqual(e42703.code, 'DB_ERROR');
  assert.strictEqual(e42703.httpStatus, 500, '42703 增量列缺失走 500 DB_ERROR 而非 503');

  assertInc('server/routes/mobileV1R04Read.js', "router.get('/hazard/list'");
  assertInc('server/routes/mobileV1R04Read.js', "router.get('/hazard/:id'");
  assertInc('server/routes/mobileV1R04Read.js', "router.get('/hazard/transition-audit/:hazardId'");
  assertInc('server/routes/mobileV1R04Read.js', 'hazards_unified_master');
  for (const m of ["router.post('/hazard", "router.put('/hazard", "router.delete('/hazard"]) assertNotInc('server/routes/mobileV1R04Read.js', m);

  const mv1 = readRel('server/routes/mobileV1.js');
  assert.ok(mv1.indexOf('router.use(mobileAuthGuard)') >= 0 && mv1.indexOf('router.use(mobileAuthGuard)') < mv1.indexOf("require('./mobileV1R04Read')"), 'mobileAuthGuard 必须先于 R04 路由挂载');

  assertInc('server/routes/hseV1AdminRead.js', "router.get('/hazard/list'");
  assertInc('server/routes/hseV1AdminRead.js', "router.get('/hazard/:id'");
  assertInc('server/routes/hseV1AdminRead.js', 't2h.listHazards');

  assertInc('server/app.js', "app.use('/api/hse/v1', authMiddleware, requireRole('admin', 'hse_manager')");
  assertInc('server/app.js', "app.use('/api/hazards', hazardsRoutes)");
  assertInc('server/app.js', "app.use('/api/mobile/v1', require('./routes/mobileV1'))");
  assertNotInc('server/app.js', "'/api/mobile/hazard'");

  // 运行时直接校验矩阵对象（避免格式化/常量声明写法演进造成静态字符串误判），语义仍为 admin/hse_manager 限定
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'TEST_ONLY_wpf-audit-local-only-jwt';
  process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'TEST_ONLY_wpf-audit-local-only-refresh';
  const { ROUTE_RBAC_MATRIX } = require(p('server/middleware/routeRbac.js'));
  for (const k of ['hazard/list', 'hazard/:id', 'hazard/transition-audit/:hazardId']) {
    assert.deepStrictEqual(ROUTE_RBAC_MATRIX[k].roles.slice().sort(), ['admin', 'hse_manager'], `routeRbac 矩阵 ${k} 应仅限 admin/hse_manager`);
  }
  assertInc('server/middleware/routeRbac.js', 'ROLE_NOT_PERMITTED');

  assertInc('安全看板vben/apps/web-naive/src/api/hse/hazard.ts', "const BASE = '/hazards'");
  assertRe('安全看板vben/apps/web-naive/src/views/hazards/index.vue', /from\s+'#\/api\/hse\/hazard'/);
  assertNotInc('安全看板vben/apps/web-naive/src/views/hazards/index.vue', '#/api/hse/inspectionCenter');
  assertInc('安全看板vben/apps/web-naive/src/api/hse/inspectionCenter.ts', 'hazard-records');
  assertInc('安全看板vben/apps/web-naive/src/api/hse/inspectionCenter.ts', '/hse/employee/hazard-records/from-inspection');
  assertInc('安全看板vben/apps/web-naive/src/api/hse/special-inspection.ts', "const BASE = '/hse/employee'");
  for (const n of ['completeHazardRecord', 'linkFormalHazardFromRecord', 'linkHazardFromRecord', 'reviewHazardRecord', 'closeHazardRecord']) {
    assertInc('安全看板vben/apps/web-naive/src/views/inspection/tasks/detail.vue', n);
  }

  assertInc('安全看板vben/apps/web-naive/src/api/hse/hseV1.ts', 'getHseV1HazardList');
  const webNaiveSrc = p('安全看板vben/apps/web-naive/src');
  const tsVue = walkFiles(webNaiveSrc, n => n.endsWith('.ts') || n.endsWith('.vue'));
  const callers = tsVue.filter(f => fs.readFileSync(f, 'utf8').includes('getHseV1HazardList'))
    .map(f => path.relative(ROOT, f).replace(/\\/g, '/')).sort();
  // P06 集成状态演进：WP-F 审计基线（P05）调用方只有 hseV1.ts 定义自身；集成 WP-C 后新增 PC 隐患页面面板真实调用
  assert.deepStrictEqual(callers, [
    '安全看板vben/apps/web-naive/src/api/hse/hseV1.ts',
    '安全看板vben/apps/web-naive/src/views/hazards/index.vue',
  ], `P06 集成后 getHseV1HazardList 调用方应为 API 定义 + PC 隐患页面面板，实际：${callers.join(',')}`);

  assertInc('安全看板vben/apps/web-antd/src/api/hse/insurance.ts', "'/hazards");
  assertInc('安全看板vben/apps/web-antd/src/views/hazards/index.vue', '#/api/hse/insurance');

  assertInc('grid-mobile-cloudflare/worker/wrangler.toml', 'FS_HAZARD_TABLE_ID = "tblnyMjxtxjpP08q"');
  assertInc('grid-mobile-cloudflare/worker/storage/index.js', 'H5隐患排查台账表');
  const srvJs = walkFiles(p('server'), n => n.endsWith('.js') && !n.endsWith('.test.js'));
  const fsTableRefs = srvJs.filter(f => fs.readFileSync(f, 'utf8').includes('tblnyMjxtxjpP08q')).map(f => path.relative(ROOT, f));
  assert.deepStrictEqual(fsTableRefs, ['server\\services\\feishuSyncClient.js'], `server 内应只有黑名单文件引用该 H5 飞书表，实际：${fsTableRefs.join(',')}`);

  assertInc('miniprogram/miniprogram/api/mobileV1Domains.ts', '${V1_PREFIX}/hazards');
  assertRe('miniprogram/miniprogram/api/mobileV1Domains.ts', /V1_PREFIX\s*=\s*'\/api\/mobile\/v1'/);
  assertInc('miniprogram/miniprogram/api/v1PageAdapter.ts', "'/api/mobile/hazard/list'");
  assertInc('miniprogram/miniprogram/api/v1PageAdapter.ts', "status: 'REPOSITORY_READY'");
  assertInc('miniprogram/miniprogram/api/v1PageAdapter.ts', "'ROUTE_NOT_MOUNTED'");
  assertInc('miniprogram/miniprogram/pages/hazard/list/list.ts', "'/api/mobile/hazard/list'");
  assertInc('miniprogram/miniprogram/pages/hazard/form/form.ts', "'/api/mobile/hazard/submit'");
  assertNotInc('miniprogram/miniprogram/api/p04PageSwitch.ts', 'loadHazard');
  assertInc('miniprogram/miniprogram/utils/config.ts', "API_BASE = 'https://njbkxxhpt.cn'");

  assertInc('server/r04-modules/t2-hazard/pgRepository.js', 'r04_hazard_transition_audit');
  const t2pg = readRel('server/r04-modules/t2-hazard/pgRepository.js');
  assert.ok(!/(?:UPDATE|INSERT\s+INTO)\s+(?:public\.)?hazards\b/i.test(t2pg), 't2 pgRepository 不得 UPDATE/INSERT hazards 主表');

  return `4 个 v1 只读端点均打 public.hazards（SELECT 14 列含 5+ 增量列；42P01→503 / 42703→DB_ERROR 500）；PRIVILEGED_ONLY 注释理由与 township 列存在矛盾；web-naive 菜单分裂两表、web-antd 走 insurance.ts 包装打 /hazards、hseV1 0 页面调用；H5 独立飞书表；小程序页面直调旧 /api/mobile/hazard/* 且 v1 adapter 为复数未挂载/501 阻断`;
});

// ---------------------------------------------------------------- 12
check('11 类闭环字段存在性核对 + 报告结构完整性 + 临时环境零残留', async () => {
  const q = async (t) => (await pool.query('SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2', [SCHEMA, t])).rows.map(r => r.column_name);
  const hzArr = await q('hazards');
  const hrArr = await q('hazard_record');
  assert.strictEqual(hzArr.length, 46, '第 12 项核验时 hazards 夹具必须恢复为干净 46 列');
  assert.strictEqual(hrArr.length, 42, '第 12 项核验时 hr 夹具必须恢复为干净 42 列');
  const hz = new Set(hzArr);
  const hr = new Set(hrArr);

  const hzMust = ['hazard_source', 'hazard_date', 'township', 'category', 'level', 'risk_level', 'deadline', 'deadline_date', 'deadline_days', 'rectification', 'measure', 'fix_date', 'rectify_date', 'actual_rectify_date', 'review_result', 'reviewer_id', 'review_date', 'status', 'checker_id', 'fixer_id', 'finder_id', 'responsible_id', 'corrector_id', 'verify_user', 'verify_date', 'responsible_dept_id', 'responsible_dept', 'grid_id', 'is_deleted'];
  const missingHz = hzMust.filter(n => !hz.has(n));
  assert.deepStrictEqual(missingHz, [], `hazards 缺失应有列：${missingHz.join(',')}`);

  const hrMust = ['source_type', 'source_id', 'hazard_code', 'task_id', 'record_id', 'employee_id', 'department_id', 'position_id', 'deadline_date', 'corrective_actions', 'actual_completion_date', 'review_status', 'review_comment', 'reviewer_id', 'review_date', 'status', 'is_closed', 'is_deleted', 'photos', 'evidence', 'hazard_title', 'hazard_description', 'hazard_level', 'hazard_category', 'hazard_type', 'created_by', 'confirmed_by', 'confirmed_at', 'report_date', 'reported_by', 'root_cause'];
  const missingHr = hrMust.filter(n => !hr.has(n));
  assert.deepStrictEqual(missingHr, [], `hazard_record 缺失应有列：${missingHr.join(',')}`);

  const bothAbsent = ['accident_id', 'insurance_id', 'project_id', 'project_name', 'closed_at', 'close_date', 'deleted_at', 'grid_inspection_record_id'];
  for (const n of bothAbsent) {
    assert.ok(!hz.has(n), `hazards 不应存在 ${n}`);
    assert.ok(!hr.has(n), `hazard_record 不应存在 ${n}`);
  }
  const hrAbsent = ['township', 'hazard_date', 'deadline', 'deadline_days', 'fix_date', 'rectify_date', 'actual_rectify_date', 'rectification', 'measure', 'review_result', 'hazard_source'];
  for (const n of hrAbsent) assert.ok(!hr.has(n), `hazard_record 不应存在 ${n}`);
  const hzAbsent = ['is_closed', 'review_status', 'review_comment', 'corrective_actions', 'actual_completion_date', 'photos', 'evidence', 'hazard_code', 'task_id', 'record_id', 'source_type', 'source_id', 'employee_id', 'department_id', 'position_id', 'root_cause', 'hazard_record_id', 'inspection_record_id'];
  for (const n of hzAbsent) assert.ok(!hz.has(n), `hazards 不应存在 ${n}（含未执行 pending 两列）`);

  // 报告结构完整性
  const reportRel = 'docs/r04-p06/wpf/R04-P06-HAZARD-MASTER-DECISION-SRC.md';
  assert.ok(fs.existsSync(p(reportRel)), '报告文件不存在：' + reportRel);
  const doc = readRel(reportRel);
  assert.ok(doc.length > 60000, `报告正文过短（${doc.length} 字符），不足以覆盖全量字段与证据`);
  for (let i = 1; i <= 16; i++) {
    const id = 'HZD-D' + String(i).padStart(2, '0');
    assert.ok(doc.includes(id), `报告缺少裁决项 ${id}`);
  }
  for (const s of ['方案 A', '方案 B', '方案 C', '方案 D', '方案 E']) assert.ok(doc.includes(s), `报告缺少 ${s}`);
  for (const s of ['NOT_VERIFIED', '未连生产库', 'wpf-tests.log', 'test-p06-wpf-hazard-audit.cjs']) assert.ok(doc.includes(s), `报告缺少 ${s}`);
  for (const s of ['/api/mobile/v1/hazard/list', '/api/mobile/v1/hazard/:id', '/api/hse/v1/hazard/list', '/api/hse/v1/hazard/:id']) assert.ok(doc.includes(s), `报告缺少只读路径 ${s}`);
  for (const s of ['隐患来源', '发现人', '责任部门', '所属项目与乡镇', '整改期限', '整改反馈', '复查人', '复查结果', '关闭状态', '关联巡查记录', '关联事故或保险记录']) assert.ok(doc.includes(s), `报告缺少 11 类关键词 ${s}`);
  assert.ok(doc.includes('21 + 25 = 46') && doc.includes('32 + 10 = 42'), '报告缺少精确列数推导式');
  assert.ok(doc.includes('14 个公共列') && doc.includes('32 个 hazards 独有') && doc.includes('28 个 hazard_record 独有'), '报告缺少公共/独有列计数表述');

  // 显式清理并断言零残留
  await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  const ns = await pool.query("SELECT count(*)::int AS n FROM pg_namespace WHERE nspname IN ('wpf_audit_fixture', 'wpf_probe_tmp')");
  assert.strictEqual(ns.rows[0].n, 0, '临时 schema 必须零残留');
  const pubNow = (await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name")).rows.map(x => x.table_name);
  assert.deepStrictEqual(pubNow, baseline.publicTables, 'public 基表集合必须与测试前完全一致');
  const migNow = (await pool.query('SELECT count(*)::int AS n FROM public.schema_migrations')).rows[0].n;
  assert.strictEqual(migNow, baseline.schemaMigrations, 'schema_migrations 行数不得变化');
  const reg = await pool.query("SELECT to_regclass('public.hazards') AS hz, to_regclass('public.hazard_record') AS hr");
  assert.strictEqual(reg.rows[0].hz, null);
  assert.strictEqual(reg.rows[0].hr, null);

  return `11 类「有/无」结论与真实列集合 100% 一致；报告含 HZD-D01..16、A–E、4 路径与边界声明；DROP 后 0 schema 残留、public 表集与 schema_migrations(${migNow}) 不变`;
});

(async function main() {
  let passed = 0;
  const failures = [];
  for (let i = 0; i < checks.length; i++) {
    const idx = String(i + 1).padStart(2, '0');
    const { name, fn } = checks[i];
    try {
      const detail = await fn();
      passed++;
      console.log(`[PASS] ${idx} ${name}`);
      if (detail) console.log(`       ↳ ${detail}`);
    } catch (e) {
      failures.push({ idx, name, err: e });
      console.log(`[FAIL] ${idx} ${name}`);
      console.log(`       ${e && e.stack ? e.stack.split('\n').slice(0, 6).join('\n       ') : String(e)}`);
    }
  }
  try {
    await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  } catch (cleanErr) {
    console.error('[CLEANUP ERROR]', cleanErr.message);
  }
  await pool.end();
  console.log(`SUMMARY: ${passed}/${checks.length} PASS (${Math.round((passed / checks.length) * 100)}%)`);
  if (failures.length) process.exitCode = 1;
})().catch(async (e) => {
  console.error('FATAL:', e);
  try { await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`); } catch (_) {}
  try { await pool.end(); } catch (_) {}
  process.exitCode = 1;
});
