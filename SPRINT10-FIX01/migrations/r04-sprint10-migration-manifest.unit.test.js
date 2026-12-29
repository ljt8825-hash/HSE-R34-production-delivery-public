'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  loadManifest,
  validateManifestObject,
  stripOuterTransaction,
  assertSafeTestDatabaseName,
} = require('../db/migrations/run-sprint10-migrations.cjs');

function makeManifest(entries) {
  return {
    schemaVersion: 'TEST',
    ledgerTable: 'public.sprint10_migration_ledger',
    prerequisiteLedger: { requiredVersions: ['001', '005', '006', '007', '008', '009', '010'] },
    entries,
  };
}

function entry(order, id, extra = {}) {
  return {
    order,
    id,
    file: `m${order}.sql`,
    sha256: 'a'.repeat(64),
    dependsOn: order > 1 ? [`m${order - 1}`] : ['r03:001'],
    idempotency: 'idempotent',
    rollbackPolicy: 'rollback',
    authoritySource: 'candidate',
    authorityStatus: 'pending',
    ...extra,
  };
}

describe('Sprint-10 FIX01 显式迁移清单与执行器纯函数', () => {
  test('候选仓库 manifest 可加载且 11 个条目连续有序并校验 SHA256', () => {
    const manifest = loadManifest();
    expect(manifest.schemaVersion).toBe('SPRINT10-FIX01-1.0.0');
    expect(manifest.entries).toHaveLength(11);
    expect(manifest.entries.map((e) => e.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const auto = manifest.entries.find((e) => e.id === 'assessment.auto_init_event_log');
    const rule = manifest.entries.find((e) => e.id === 'assessment.rule_engine_tables');
    const base = manifest.entries.find((e) => e.id === 'assessment.base_tables');
    expect(base.order).toBeLessThan(auto.order);
    expect(auto.order).toBeLessThan(rule.order);
    expect(auto.dependsOn).toContain('assessment.base_tables');
    expect(rule.dependsOn).toContain('assessment.base_tables');
  });

  test('manifest 条目顺序必须从 1 连续递增', () => {
    const m = makeManifest([entry(2, 'a')]);
    expect(() => validateManifestObject(m, { readFile: () => 'select 1' })).toThrow(/连续递增/);
  });

  test('依赖必须位于当前条目之前', () => {
    const m = makeManifest([entry(1, 'a', { dependsOn: ['b'] }), entry(2, 'b')]);
    expect(() => validateManifestObject(m, { readFile: () => 'select 1' })).toThrow(/不在其之前/);
  });

  test('文件 SHA256 不一致时 fail-closed', () => {
    const m = makeManifest([entry(1, 'a')]);
    expect(() => validateManifestObject(m, { readFile: () => 'tampered sql' })).toThrow(/SHA256/);
  });

  test('禁止字典序之外的未知 r03 前置依赖', () => {
    const m = makeManifest([entry(1, 'a', { dependsOn: ['r03:999'] })]);
    expect(() => validateManifestObject(m, { readFile: () => 'select 1' })).toThrow(/未知基础迁移/);
  });

  test('stripOuterTransaction 去除文件外层 BEGIN/COMMIT 且保留正文', () => {
    const sql = '-- comment\nBEGIN;\nCREATE TABLE t(id int);\nCOMMIT;\n';
    const r = stripOuterTransaction(sql);
    expect(r.hadOuterTransaction).toBe(true);
    expect(r.body).toContain('CREATE TABLE t(id int);');
    expect(r.body).not.toMatch(/^\s*BEGIN\s*;/im);
    expect(r.body).not.toMatch(/COMMIT\s*;\s*$/i);
  });

  test('stripOuterTransaction 对外层事务不成对 fail-closed', () => {
    expect(() => stripOuterTransaction('BEGIN;\nSELECT 1;')).toThrow(/不成对/);
  });

  test('stripOuterTransaction 对嵌套事务控制 fail-closed', () => {
    expect(() => stripOuterTransaction('BEGIN;\nSELECT 1;\nBEGIN;\nCOMMIT;\nCOMMIT;')).toThrow(/嵌套事务/);
  });

  test('仅允许 test_* / *_test 测试库名', () => {
    expect(() => assertSafeTestDatabaseName('test_hse_fix01')).not.toThrow();
    expect(() => assertSafeTestDatabaseName('hse_test')).not.toThrow();
    expect(() => assertSafeTestDatabaseName('safety_dashboard')).toThrow(/拒绝/);
    expect(() => assertSafeTestDatabaseName('prod_db')).toThrow(/拒绝/);
    expect(() => assertSafeTestDatabaseName('')).toThrow(/未显式指定/);
  });

  test('临时目录清单路径越界拒绝', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sprint10-manifest-'));
    fs.writeFileSync(path.join(dir, 'm1.sql'), 'select 1;');
    const sha = require('crypto').createHash('sha256').update('select 1;').digest('hex');
    const manifest = makeManifest([entry(1, 'a', { file: '../outside.sql', sha256: sha })]);
    const mp = path.join(dir, 'm.json');
    fs.writeFileSync(mp, JSON.stringify(manifest));
    expect(() => loadManifest(mp, dir)).toThrow(/仓库内相对路径|越界|SHA256/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});