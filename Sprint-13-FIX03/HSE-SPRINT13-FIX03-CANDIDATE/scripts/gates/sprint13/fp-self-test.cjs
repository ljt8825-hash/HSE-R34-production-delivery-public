#!/usr/bin/env node
/**
 * Sprint-13 WP-F — db-fingerprint 稳定排序修复自测（隔离库 test_hse_sprint13_fp / _fp2）
 *
 * 覆盖边界用例：重复行、NULL、JSONB（键序/数字表示/嵌套/标量/null 值）、
 *   特殊字符（单引号、换行、反斜杠、Unicode/中文、emoji）、空字符串 vs NULL、
 *   宽度/类型（varchar/text/int/bigint/numeric/bool/timestamptz/date/array/uuid）。
 *
 * 验证项：
 *   A. ctid 变化后指纹不变（UPDATE 同行回写 / 插入删除临时行 / VACUUM ANALYZE）；
 *      并保留 Sprint-11 旧 ctid 排序实现的 before/after 对照（旧实现预期会变）。
 *   B. dump → restore 后指纹 identical。
 *   C. 内容真变化（改 1 值 / 插 1 行 / 删 1 行 / 重复行多 1 条）指纹必变。
 *   D. 大表/宽表性能可接受（记录耗时与行数）。
 *
 * 仅操作本工作线自有库 test_hse_sprint12_fp / test_hse_sprint12_fp2；
 * 不连接 5432 / 生产 / 云库；不 DROP 其他库。
 *
 * 用法（在 worktree 根执行）：
 *   node deploy/tests/sprint12/fp-self-test.cjs --out <evidence.json>
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const WORKTREE = path.resolve(__dirname, '..', '..', '..');
const PG = { host: '127.0.0.1', port: 55432, user: 'postgres' };
const DB_FP = process.env.FP_DB_A || 'test_hse_sprint13_fp';
const DB_FP2 = process.env.FP_DB_B || 'test_hse_sprint13_fp2';
const FP_SCRIPT = path.join(WORKTREE, 'deploy', 'tests', 'sprint11', 'db-fingerprint.cjs');
const EVID_DIR = process.env.FP_EVID_DIR || path.join(WORKTREE, '..', '..', 'evidence', 'wp-f-gates', 'fp');

const pg = require(path.join(WORKTREE, 'server', 'node_modules', 'pg'));

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

async function makePool(dbName) {
  return new pg.Pool({ host: PG.host, port: PG.port, user: PG.user, database: dbName, max: 1, connectionTimeoutMillis: 20000, idleTimeoutMillis: 30000 });
}

async function run(client, text, params) {
  const r = await client.query(text, params || []);
  return r;
}

async function dropCreateDb(pool, dbName) {
  const c = await pool.connect();
  try {
    await run(c, `DROP DATABASE IF EXISTS "${dbName}"`);
    await run(c, `CREATE DATABASE "${dbName}"`);
  } finally { c.release(); }
}

// ---------- 边界用例数据 ----------

const PK_INT_ROWS = [
  { id: 1, label: 'plain', note: 'note', flags: true, payload: { k: 'v' }, amount: '10.5', at: new Date('2026-12-29T01:00:00Z') },
  { id: 2, label: "it's a quote", note: 'line1\nline2', flags: false, payload: { b: 1, a: 2 }, amount: '0.100', at: new Date('2026-12-29T02:00:00Z') },
  { id: 3, label: '中文 emoji 🚨', note: 'back\\slash', flags: null, payload: { x: null, arr: [1, 2, 3] }, amount: '-3', at: new Date('2026-12-29T03:00:00Z') },
  { id: 4, label: '', note: null, flags: null, payload: null, amount: null, at: null },
  { id: 5, label: 'tab\there', note: 'multi\nline\ntext', flags: true, payload: { s: '中文', emoji: '😀🚨' }, amount: '99.99', at: new Date('2026-12-29T04:00:00Z') },
];

const PK_COMPOSITE_ROWS = [
  { a: 1, b: 'a', c: 'row one' },
  { a: 1, b: 'b', c: 'row two' },
  { a: 2, b: 'a', c: 'same composite key, third col differs' },
  { a: 2, b: 'c', c: 'another composite pair' },
];

// 无主键表：保留重复行
const NO_PK_ROWS = [
  { label: 'dup', note: 'row', payload: { x: 1 } },
  { label: 'dup', note: 'row', payload: { x: 1 } },
  { label: null, note: 'note', payload: null },
  { label: '', note: 'empty label', payload: { y: 2 } },
  { label: 'quote\nnewline\\back', note: '中文😀', payload: { z: 3 } },
];

const JSONB_ROWS = [
  { id: 1, j: { b: 1, a: 2, nested: { d: 4, c: 3 } } },
  { id: 2, j: { nums: [1.0, 2.5, 0.1], null: null } },
  { id: 3, j: 'plain string' },
  { id: 4, j: null },
];

function lcg(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

async function seedSchema(client) {
  await run(client, `CREATE TABLE fp_pk_int (
    id integer PRIMARY KEY, label text, note varchar(255), flags boolean,
    payload jsonb, amount numeric, at timestamptz
  )`);
  await run(client, `CREATE TABLE fp_pk_composite (
    a integer, b text, c text, PRIMARY KEY (a, b)
  )`);
  await run(client, `CREATE TABLE fp_no_pk (
    label text, note text, payload jsonb
  )`);
  await run(client, `CREATE TABLE fp_jsonb_types (
    id integer PRIMARY KEY, j jsonb
  )`);
  await run(client, `CREATE TABLE fp_wide (
    id integer PRIMARY KEY,
    c1 text, c2 text, c3 text, c4 text, c5 text, c6 text, c7 text, c8 text,
    c9 text, c10 text, c11 text, c12 text, c13 text, c14 text, c15 text, c16 text,
    c17 text, c18 text, c19 text, c20 text,
    n1 bigint, n2 numeric, j jsonb
  )`);

  for (const r of PK_INT_ROWS) {
    await run(client,
      `INSERT INTO fp_pk_int (id,label,note,flags,payload,amount,at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [r.id, r.label, r.note, r.flags, JSON.stringify(r.payload), r.amount, r.at]);
  }
  for (const r of PK_COMPOSITE_ROWS) {
    await run(client, `INSERT INTO fp_pk_composite (a,b,c) VALUES ($1,$2,$3)`, [r.a, r.b, r.c]);
  }
  for (const r of NO_PK_ROWS) {
    await run(client, `INSERT INTO fp_no_pk (label,note,payload) VALUES ($1,$2,$3)`,
      [r.label, r.note, JSON.stringify(r.payload)]);
  }
  for (const r of JSONB_ROWS) {
    await run(client, `INSERT INTO fp_jsonb_types (id,j) VALUES ($1,$2::jsonb)`,
      [r.id, r.j === null ? null : JSON.stringify(r.j)]);
  }

  const rand = lcg(42);
  const WIDE_ROWS = 600;
  for (let i = 1; i <= WIDE_ROWS; i++) {
    const cols = [];
    for (let k = 1; k <= 20; k++) cols.push(`w${k}-${Math.floor(rand() * 100000)}`);
    const n1 = Math.floor(rand() * 1_000_000);
    const n2 = (rand() * 1000).toFixed(4);
    const j = { idx: i, tag: `t${i % 7}`, vals: [Math.floor(rand() * 100), Math.floor(rand() * 100)] };
    await run(client,
      `INSERT INTO fp_wide (id,c1,c2,c3,c4,c5,c6,c7,c8,c9,c10,c11,c12,c13,c14,c15,c16,c17,c18,c19,c20,n1,n2,j)
       VALUES ($1,${cols.map((_, k) => `$${k + 2}`).join(',')},$22,$23,$24::jsonb)`,
      [i, ...cols, n1, n2, JSON.stringify(j)]);
  }
}

// ---------- 指纹采集（调用修复后的 CLI） ----------

async function collectFingerprint(dbName, outFile) {
  const started = Date.now();
  const env = {
    ...process.env,
    DB_HOST: PG.host, DB_PORT: String(PG.port), DB_USER: PG.user,
    DB_NAME: dbName, DB_DATABASE: dbName,
  };
  await new Promise((resolve, reject) => {
    execFile(process.execPath, [FP_SCRIPT, '--out', outFile], { env, cwd: WORKTREE, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) { reject(new Error(`fingerprint CLI 失败: ${err.message}\n${stderr}\n${stdout}`)); return; }
        resolve({ stdout, stderr });
      });
  });
  const fp = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  fp._elapsedMs = Date.now() - started;
  return fp;
}

// ---------- 旧 ctid 排序实现对照（Sprint-11 行为复现） ----------

async function legacyCtidChecksum(client, table) {
  const safe = '"' + table.replace(/"/g, '""') + '"';
  const r = await client.query(
    `SELECT md5(string_agg(md5(row_to_json(t)::text), '|' ORDER BY t.ctid::text)) AS agg
       FROM ${safe} t`);
  return r.rows[0].agg;
}

function compareFingerprints(src, tgt) {
  const s = new Map(src.tables.map((t) => [t.table, t]));
  const t = new Map(tgt.tables.map((t) => [t.table, t]));
  const onlyS = [...s.keys()].filter((k) => !t.has(k));
  const onlyT = [...t.keys()].filter((k) => !s.has(k));
  const rowDiff = [], csDiff = [];
  for (const k of s.keys()) {
    if (!t.has(k)) continue;
    const a = s.get(k), b = t.get(k);
    if (a.count !== b.count) rowDiff.push({ table: k, source: a.count, target: b.count });
    if ((a.checksum || null) !== (b.checksum || null)) csDiff.push({ table: k, source: a.checksum, target: b.checksum });
  }
  return { onlyInSource: onlyS, onlyInTarget: onlyT, rowDiff, checksumDiff: csDiff,
    identical: onlyS.length === 0 && onlyT.length === 0 && rowDiff.length === 0 && csDiff.length === 0 };
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outFile = outIdx >= 0 ? args[outIdx + 1] : path.join(EVID_DIR, 'fp-self-test.json');
  fs.mkdirSync(EVID_DIR, { recursive: true });

  const evidence = {
    startedAt: new Date().toISOString(),
    target: { host: PG.host, port: PG.port, databases: [DB_FP, DB_FP2] },
    steps: {},
    assertions: [],
  };

  const maintenance = await makePool('postgres');
  try {
    // 1) 重建自有库
    await dropCreateDb(maintenance, DB_FP);
    await dropCreateDb(maintenance, DB_FP2);

    const fpPool = await makePool(DB_FP);
    const client = await fpPool.connect();
    try {
      await seedSchema(client);
      evidence.seed = { tables: PK_INT_ROWS.length + PK_COMPOSITE_ROWS.length + NO_PK_ROWS.length + JSONB_ROWS.length + 600 };
    } finally { client.release(); await fpPool.end(); }

    // 2) 基线指纹 F1
    const f1File = path.join(EVID_DIR, 'fp-baseline.json');
    const F1 = await collectFingerprint(DB_FP, f1File);
    evidence.steps.baseline = { file: f1File, tableCount: F1.tableCount, totalRows: F1.totalRows, elapsedMs: F1._elapsedMs };

    // 3) 项 A：ctid 变化（同行回写 + 临时插入删除 + VACUUM ANALYZE）
    const fpPoolA = await makePool(DB_FP);
    const cA = await fpPoolA.connect();
    try {
      const tables = F1.tables.map((t) => t.table);
      const legacyBefore = {};
      for (const t of tables) legacyBefore[t] = await legacyCtidChecksum(cA, t);

      // 对每张表：取第一列做 `col = col` 回写，强制新元组版本（值不变，ctid 变化）
      for (const t of tables) {
        const cols = (await run(cA,
          `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position LIMIT 1`,
          [t])).rows;
        if (cols.length) {
          const safe = '"' + t.replace(/"/g, '""') + '"';
          const col = '"' + cols[0].column_name.replace(/"/g, '""') + '"';
          await run(cA, `UPDATE ${safe} SET ${col} = ${col}`);
        }
      }
      // 临时插入一行再删除，扰动物理布局
      const tmpCols = (await run(cA,
        `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='fp_no_pk' ORDER BY ordinal_position`)).rows;
      await run(cA, `INSERT INTO fp_no_pk (label,note,payload) VALUES ('__tmp__','x',null)`);
      await run(cA, `DELETE FROM fp_no_pk WHERE label='__tmp__'`);
      await run(cA, `VACUUM ANALYZE`);

      const legacyAfter = {};
      for (const t of tables) legacyAfter[t] = await legacyCtidChecksum(cA, t);

      const f2File = path.join(EVID_DIR, 'fp-after-ctid-change.json');
      const F2 = await collectFingerprint(DB_FP, f2File);
      evidence.steps.ctidChange = {
        file: f2File, tableCount: F2.tableCount, totalRows: F2.totalRows, elapsedMs: F2._elapsedMs,
        legacyBefore, legacyAfter,
      };

      // 新实现：内容不变 → 指纹必须一致
      const cmpA = compareFingerprints(F1, F2);
      evidence.assertions.push({
        id: 'A-new-fingerprint-stable-after-ctid-change',
        pass: cmpA.identical,
        detail: cmpA,
      });
      // 旧实现：至少一张表的 ctid 排序校验和发生变化（证明 Sprint-11 缺陷存在）
      const legacyChangedTables = tables.filter((t) => legacyBefore[t] !== legacyAfter[t]);
      evidence.assertions.push({
        id: 'A-legacy-ctid-method-changed-on-same-content',
        pass: legacyChangedTables.length > 0,
        legacyChangedCount: legacyChangedTables.length,
        legacyChangedTables,
      });
    } finally { cA.release(); await fpPoolA.end(); }

    // 4) 项 B：dump → restore 后指纹 identical
    const dumpFile = path.join(EVID_DIR, 'fp-baseline.dump');
    await new Promise((resolve, reject) => {
      execFile('pg_dump', ['-h', PG.host, '-p', String(PG.port), '-U', PG.user, '-d', DB_FP, '-Fc', '-f', dumpFile],
        { env: { ...process.env, PATH: process.env.PATH }, maxBuffer: 16 * 1024 * 1024 },
        (err, stdout, stderr) => err ? reject(new Error(`${err.message}\n${stderr}`)) : resolve({ stdout, stderr }));
    });
    const dumpStat = fs.statSync(dumpFile);
    const dumpHash = sha256(fs.readFileSync(dumpFile));

    // 还原到 DB_FP2
    const fp2Pool = await makePool(DB_FP2);
    const cB = await fp2Pool.connect();
    try {
      await new Promise((resolve, reject) => {
        execFile('pg_restore', ['-h', PG.host, '-p', String(PG.port), '-U', PG.user, `--dbname=${DB_FP2}`, '--no-owner', '--no-privileges', '--exit-on-error', dumpFile],
          { env: { ...process.env, PATH: process.env.PATH }, maxBuffer: 16 * 1024 * 1024 },
          (err, stdout, stderr) => err ? reject(new Error(`${err.message}\n${stderr}`)) : resolve({ stdout, stderr }));
      });
      const f2rFile = path.join(EVID_DIR, 'fp-restored.json');
      const F2R = await collectFingerprint(DB_FP2, f2rFile);
      const cmpB = compareFingerprints(F1, F2R);
      evidence.steps.dumpRestore = {
        dumpFile, dumpBytes: dumpStat.size, dumpSha256: dumpHash,
        restoredDb: DB_FP2, fingerprintFile: f2rFile,
        tableCount: F2R.tableCount, totalRows: F2R.totalRows, elapsedMs: F2R._elapsedMs,
        compare: cmpB,
      };
      evidence.assertions.push({ id: 'B-dump-restore-identical', pass: cmpB.identical, detail: cmpB });
    } finally { cB.release(); await fp2Pool.end(); }

    // 5) 项 C：内容真变化 → 指纹必变
    const fpPoolC = await makePool(DB_FP);
    const cC = await fpPoolC.connect();
    try {
      // C1: 改 1 个值
      await run(cC, `UPDATE fp_pk_int SET label = $1 WHERE id = 1`, ['label-changed']);
      // C2: 插 1 行
      await run(cC, `INSERT INTO fp_pk_int (id,label,note,flags,payload,amount,at) VALUES (999,'inserted','n',true,'{"q":1}','1',now())`);
      // C3: 删 1 行
      await run(cC, `DELETE FROM fp_pk_composite WHERE a=2 AND b='a'`);
      // C4: 重复行多 1 条（无主键表）
      await run(cC, `INSERT INTO fp_no_pk (label,note,payload) VALUES ('dup','row','{"x":1}')`);

      const f3File = path.join(EVID_DIR, 'fp-after-content-change.json');
      const F3 = await collectFingerprint(DB_FP, f3File);
      const cmpC = compareFingerprints(F1, F3);
      evidence.steps.contentChange = { file: f3File, compare: cmpC };
      // 受影响表必须出现行数或校验和差异
      const affected = ['fp_pk_int', 'fp_pk_composite', 'fp_no_pk'];
      const affectedDiff = affected.filter((t) => {
        const d = [...cmpC.rowDiff, ...cmpC.checksumDiff].find((x) => x.table === t);
        return !!d;
      });
      evidence.assertions.push({
        id: 'C-content-change-detected',
        pass: affectedDiff.length === affected.length,
        affectedTables: affectedDiff,
        detail: cmpC,
      });
    } finally { cC.release(); await fpPoolC.end(); }

    // 6) 项 D：性能（宽表/全表采集耗时，已记录在各步 elapsedMs）
    const wide = F1.tables.find((t) => t.table === 'fp_wide');
    evidence.perf = {
      wideTableRows: wide ? wide.count : null,
      wideTableChecksum: wide ? wide.checksum : null,
      baselineCollectMs: F1._elapsedMs,
      tables: F1.tables.map((t) => ({ table: t.table, count: t.count, hasPk: t.hasPk, checksum: t.checksum })),
    };

    // 7) 还原 DB_FP 到基线（从 dump 恢复，留干净状态）
    const fpPoolR = await makePool(DB_FP);
    const cR = await fpPoolR.connect();
    try {
      await new Promise((resolve, reject) => {
        execFile('pg_restore', ['-h', PG.host, '-p', String(PG.port), '-U', PG.user, `--dbname=${DB_FP}`, '--no-owner', '--no-privileges', '--exit-on-error', '--clean', dumpFile],
          { env: { ...process.env, PATH: process.env.PATH }, maxBuffer: 16 * 1024 * 1024 },
          (err, stdout, stderr) => err ? reject(new Error(`${err.message}\n${stderr}`)) : resolve({ stdout, stderr }));
      });
      const fClean = path.join(EVID_DIR, 'fp-after-clean-restore.json');
      const FC = await collectFingerprint(DB_FP, fClean);
      const cmpClean = compareFingerprints(F1, FC);
      evidence.steps.cleanRestore = { file: fClean, compare: cmpClean, identical: cmpClean.identical };
    } finally { cR.release(); await fpPoolR.end(); }
  } finally {
    await maintenance.end();
  }

  evidence.finishedAt = new Date().toISOString();
  evidence.allPass = evidence.assertions.every((a) => a.pass);
  fs.writeFileSync(outFile, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({
    ok: evidence.allPass,
    assertions: evidence.assertions.map((a) => ({ id: a.id, pass: a.pass })),
    outFile,
  }));
  if (!evidence.allPass) process.exit(1);
}

main().catch((err) => {
  console.error('[fp-self-test][fatal]', err.message || err);
  process.exit(1);
});
