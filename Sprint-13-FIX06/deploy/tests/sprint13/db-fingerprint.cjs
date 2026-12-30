#!/usr/bin/env node
/**
 * Sprint-12 WP-F 发布门禁 — 隔离库指纹采集（只读，稳定排序，与物理 ctid 解耦）
 *
 * 用途：对指定隔离 PostgreSQL 库采集 public schema 基线表的行数与行级校验和，
 *       输出 JSON 指纹，供备份前/恢复后逐表比对。
 *
 * Sprint-12 修复（替代 Sprint-11 的 ctid 排序实现）：
 *   - Sprint-11 旧实现 `ORDER BY t.ctid::text`：ctid 是物理元组位置，UPDATE/插入/删除
 *     后以及 dump→restore 后都会变化，导致相同内容的两份库指纹不一致（误报差异）。
 *   - 有主键（含复合主键）的表：按主键列稳定排序（SQL ORDER BY 用带引号标识符）；
 *     行级指纹按主键顺序聚合。
 *   - 无主键的表：每行计算 canonical row text 的哈希，形成「保留重复行的 multiset」，
 *     对行哈希列表做字典序排序后聚合，顺序与物理布局无关。
 *   - 行文本规范化：NULL 与空字符串区分；jsonb/json 列以 ::text 取数据库规范文本
 *     （键序、数字表示由 PostgreSQL 规范化）；特殊字符（单引号、换行、反斜杠、
 *     Unicode/中文、emoji）按 UTF-8 文本进入规范化序列化。
 *
 * fail-closed 守卫（在建立任何业务查询前校验）：
 *   - DB_HOST 必须为回环地址（127.0.0.1 / localhost）；
 *   - DB_PORT 必须显式提供且不得为 5432；
 *   - DB_NAME 必须匹配 ^test_[a-zA-Z0-9_]+$ 且不等于 safety_dashboard；
 *   - 连接后 SELECT current_database() 二次核对库名一致。
 *
 * 用法：
 *   DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_sprint12_gate \
 *     node deploy/tests/sprint11/db-fingerprint.cjs --out fingerprint.json
 *
 * 输出字段（向后兼容 db-compare.cjs）：
 *   tables[].table / count / checksum；新增 hasPk / pk 供审计。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// pg 位于 server/node_modules（junction），从 deploy 目录直接 require 需回退到该路径。
const WORKTREE_ROOT = path.resolve(__dirname, '..', '..', '..');
let pg;
try { pg = require('pg'); } catch { pg = require(path.join(WORKTREE_ROOT, 'server', 'node_modules', 'pg')); }
const { Pool } = pg;

const LOOPBACK = new Set(['127.0.0.1', 'localhost']);
const DEFAULT_PORT = 5432;

function fail(msg) {
  console.error('[fingerprint][fail-closed] ' + msg);
  process.exit(2);
}

function assertSafeEnv(env) {
  const host = String(env.DB_HOST || '127.0.0.1');
  if (!LOOPBACK.has(host)) fail(`DB_HOST 非回环地址，拒绝: ${JSON.stringify(host)}`);
  const portRaw = env.DB_PORT;
  if (portRaw === undefined || portRaw === null || String(portRaw).trim() === '') {
    fail('DB_PORT 未显式提供，拒绝回落 5432');
  }
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === DEFAULT_PORT) {
    fail(`DB_PORT 非法（必须 1024-65535 且非 5432）: ${JSON.stringify(portRaw)}`);
  }
  const db = String(env.DB_NAME || env.DB_DATABASE || '');
  if (!/^test_[a-zA-Z0-9_]+$/.test(db) || db === 'safety_dashboard') {
    fail(`目标库名不允许（仅专用测试库 test_*）: ${JSON.stringify(db)}`);
  }
  return { host, port, db };
}

function quoteIdent(name) {
  return '"' + String(name).replace(/"/g, '""') + '"';
}

function md5Hex(text) {
  return crypto.createHash('md5').update(text, 'utf8').digest('hex');
}

/**
 * 规范化单个列值为稳定文本（跨 dump/restore 一致）。
 * 返回的片段已区分 NULL 与空串、对象键序与数组顺序。
 */
function canonicalValue(value) {
  if (value === null || value === undefined) return '⟨NULL⟩';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value.toString('base64');
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalValue).join(',') + ']';
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalValue(value[k])).join(',') + '}';
  }
  return String(value);
}

/** 规范化整行：列按 ordinal_position 顺序，片段 `col=canonical`，分隔符 \u001f。 */
function canonicalRow(columns, row) {
  return columns
    .map((col) => `${quoteIdent(col.name)}=${canonicalValue(row[col.name])}`)
    .join('\u001f');
}

async function getPrimaryKey(client, table) {
  const r = await client.query(
    `SELECT kcu.column_name, kcu.ordinal_position
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema = 'public'
        AND tc.table_name = $1
        AND tc.constraint_type = 'PRIMARY KEY'
      ORDER BY kcu.ordinal_position`,
    [table]
  );
  return r.rows.map((x) => x.column_name);
}

async function getColumns(client, table) {
  const r = await client.query(
    `SELECT column_name, ordinal_position, udt_name, data_type
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1
      ORDER BY ordinal_position`,
    [table]
  );
  return r.rows.map((x) => ({
    name: x.column_name,
    ordinal: x.ordinal_position,
    udt: x.udt_name,
    dataType: x.data_type,
  }));
}

/** 构造 SELECT 列表：jsonb/json 列 ::text 取规范文本，其余原样。 */
function selectList(columns) {
  return columns
    .map((col) => {
      const id = quoteIdent(col.name);
      if (col.udt === 'jsonb' || col.udt === 'json') return `${id}::text AS ${id}`;
      return id;
    })
    .join(', ');
}

async function fingerprintTable(client, table) {
  const columns = await getColumns(client, table);
  const pk = await getPrimaryKey(client, table);
  const hasPk = pk.length > 0;
  const safe = quoteIdent(table);

  let count = 0;
  let checksum = null;
  let rowHashes = [];

  const c = await client.query(`SELECT count(*)::int AS n FROM ${safe}`);
  count = c.rows[0].n;

  if (count > 0) {
    const orderBy = hasPk
      ? `ORDER BY ${pk.map((k) => quoteIdent(k)).join(', ')}`
      : '';
    const rows = (await client.query(
      `SELECT ${selectList(columns)} FROM ${safe} t ${orderBy}`
    )).rows;

    rowHashes = rows.map((row) => md5Hex(canonicalRow(columns, row)));

    if (hasPk) {
      // 主键表：按主键顺序聚合（顺序稳定，与物理 ctid 无关）
      checksum = md5Hex(rowHashes.join('|'));
    } else {
      // 无主键表：行哈希 multiset 字典序排序后聚合（保留重复行，顺序与布局无关）
      const sorted = [...rowHashes].sort();
      checksum = md5Hex(sorted.join('|'));
    }
  }

  return {
    table,
    count,
    checksum,
    hasPk,
    pk,
    rowCount: rowHashes.length,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outFile = outIdx >= 0 ? args[outIdx + 1] : null;
  if (!outFile) fail('必须提供 --out <fingerprint.json>');

  const { host, port, db } = assertSafeEnv(process.env);

  const pool = new Pool({
    host, port, user: process.env.DB_USER || 'postgres', database: db,
    max: 1, connectionTimeoutMillis: 20000,
  });
  const client = await pool.connect();
  try {
    const identity = await client.query(
      'SELECT current_database() AS db_name, current_user AS db_user, inet_server_addr()::text AS addr, inet_server_port() AS server_port'
    );
    if (identity.rows[0].db_name !== db) {
      fail(`连接库名(${identity.rows[0].db_name})与期望(${db})不一致，已中止`);
    }

    const tables = (await client.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema='public' AND table_type='BASE TABLE'
        ORDER BY table_name`
    )).rows.map((r) => r.table_name);

    const tablesOut = [];
    for (const table of tables) {
      try {
        tablesOut.push(await fingerprintTable(client, table));
      } catch (err) {
        tablesOut.push({ table, count: 0, checksum: null, hasPk: false, pk: [], error: String(err.message) });
      }
    }

    const fingerprint = {
      generatedAt: new Date().toISOString(),
      source: { host, port, database: db, user: identity.rows[0].db_user, serverAddr: identity.rows[0].addr },
      tableCount: tablesOut.length,
      totalRows: tablesOut.reduce((s, t) => s + t.count, 0),
      ordering: {
        primaryKey: '主键表按主键列稳定排序（带引号标识符 ORDER BY）',
        noPrimaryKey: '无主键表按行哈希 multiset 字典序排序聚合（保留重复行）',
        note: '指纹与物理 ctid/物理布局解耦；jsonb/json 以 ::text 规范文本参与规范化',
      },
      tables: tablesOut,
    };

    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    fs.writeFileSync(path.resolve(outFile), JSON.stringify(fingerprint, null, 2));
    console.log(JSON.stringify({
      ok: true, db, tableCount: tablesOut.length, totalRows: fingerprint.totalRows, outFile,
    }));
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => { console.error(err.message || err); process.exit(1); });
