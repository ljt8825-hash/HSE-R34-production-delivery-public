'use strict';

/**
 * R05 WP-C 公共 schema 快照与一致性比对工具。
 * 记录每张表的行数、列、主键列、PK/FK/UNIQUE/CHECK 约束数、索引数；
 * 可选按主键（无主键则全列）排序分页计算确定性 JS 端 SHA256 校验和。
 */

const crypto = require('crypto');
const { quoteIdent } = require('./db-safety.cjs');

function canonicalValue(v) {
  if (v === null || v === undefined) return null;
  if (Buffer.isBuffer(v)) return { __bytea_hex: v.toString('hex') };
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(canonicalValue);
  if (typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = canonicalValue(v[k]);
    return out;
  }
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number' && !Number.isFinite(v)) return String(v);
  return v;
}

function canonicalRow(row, columns) {
  const out = {};
  for (const c of columns) out[c] = canonicalValue(row[c]);
  return JSON.stringify(out);
}

async function getPrimaryKeyColumns(client, tableName) {
  const r = await client.query(
    `SELECT a.attname AS col
     FROM pg_constraint c
     JOIN LATERAL unnest(c.conkey) WITH ORDINALITY u(attnum, ord) ON true
     JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = u.attnum
     WHERE c.conrelid = $1::regclass AND c.contype = 'p'
     ORDER BY u.ord`,
    [`public.${quoteIdent(tableName)}`]
  );
  return r.rows.map((x) => x.col);
}

async function computeTableChecksum(client, tableName, columns, orderColumns, rowCount, batchSize = 1000) {
  const order = orderColumns.length ? orderColumns : columns;
  const orderSql = order.length ? `ORDER BY ${order.map(quoteIdent).join(', ')}` : '';
  const hash = crypto.createHash('sha256');
  let offset = 0;
  let hashedRows = 0;
  while (offset < rowCount) {
    const r = await client.query(
      `SELECT * FROM public.${quoteIdent(tableName)} ${orderSql} LIMIT $1 OFFSET $2`,
      [batchSize, offset]
    );
    if (r.rows.length === 0) break;
    for (const row of r.rows) {
      hash.update(canonicalRow(row, columns), 'utf8');
      hash.update('\n', 'utf8');
    }
    hashedRows += r.rows.length;
    offset += r.rows.length;
  }
  return { sha256: hash.digest('hex'), hashedRows };
}

async function collectSnapshot(client, { includeChecksums = false, batchSize = 1000, databaseLabel } = {}) {
  const ident = (await client.query('SELECT current_database() AS db_name')).rows[0].db_name;
  const tablesRes = await client.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
  );
  const tables = {};
  let totalRows = 0;
  let totalConstraints = 0;
  let totalFks = 0;
  let totalIndexes = 0;

  for (const { tablename } of tablesRes.rows) {
    const colsRes = await client.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
      [tablename]
    );
    const columns = colsRes.rows.map((r) => r.column_name);
    const pkColumns = await getPrimaryKeyColumns(client, tablename);

    const cRes = await client.query(
      `SELECT contype, count(*)::int AS n FROM pg_constraint WHERE conrelid = $1::regclass GROUP BY contype`,
      [`public.${quoteIdent(tablename)}`]
    );
    const byType = {};
    for (const row of cRes.rows) byType[row.contype] = Number(row.n);
    const constraintCount = Object.values(byType).reduce((a, b) => a + b, 0);

    const idxRes = await client.query(
      `SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = 'public' AND tablename = $1`,
      [tablename]
    );
    const rcRes = await client.query(`SELECT count(*)::bigint AS n FROM public.${quoteIdent(tablename)}`);
    const rowCount = Number(rcRes.rows[0].n);

    const entry = {
      rowCount,
      columns,
      pkColumns,
      primaryKeyCount: byType.p || 0,
      foreignKeyCount: byType.f || 0,
      uniqueConstraintCount: byType.u || 0,
      checkConstraintCount: byType.c || 0,
      excludeConstraintCount: byType.x || 0,
      constraintCount,
      indexCount: Number(idxRes.rows[0].n),
    };
    if (includeChecksums) {
      const ck = await computeTableChecksum(client, tablename, columns, pkColumns, rowCount, batchSize);
      if (ck.hashedRows !== rowCount) {
        throw new Error(`快照计算行数不一致: ${tablename} expected=${rowCount} hashed=${ck.hashedRows}`);
      }
      entry.sha256 = ck.sha256;
    }
    tables[tablename] = entry;
    totalRows += rowCount;
    totalConstraints += constraintCount;
    totalFks += entry.foreignKeyCount;
    totalIndexes += entry.indexCount;
  }

  return {
    schemaVersion: 1,
    database: databaseLabel || ident,
    capturedAt: new Date().toISOString(),
    includesChecksums: includeChecksums,
    tableCount: tablesRes.rows.length,
    totalRows,
    totalConstraints,
    totalForeignKeys: totalFks,
    totalIndexes,
    tables,
  };
}

function compareSnapshots(expectedInput, actualInput, opts = {}) {
  const expected = (expectedInput && expectedInput.snapshot) || expectedInput || {};
  const actual = (actualInput && actualInput.snapshot) || actualInput || {};
  const expTables = expected.tables || {};
  const actTables = actual.tables || {};
  const expNames = Object.keys(expTables).sort();
  const actNames = Object.keys(actTables).sort();
  const expSet = new Set(expNames);
  const actSet = new Set(actNames);
  const missingTables = expNames.filter((t) => !actSet.has(t));
  const extraTables = opts.allowExtraTables ? [] : actNames.filter((t) => !expSet.has(t));
  const mismatches = [];

  for (const t of missingTables) mismatches.push({ table: t, kind: 'MISSING_TABLE' });
  for (const t of extraTables) mismatches.push({ table: t, kind: 'EXTRA_TABLE' });

  let rowsVerified = 0;
  let checksumMismatches = 0;
  let tablesMatched = 0;
  let tablesCompared = 0;

  for (const t of expNames) {
    if (!actSet.has(t)) continue;
    tablesCompared++;
    const et = expTables[t];
    const at = actTables[t];
    const tableMismatches = [];
    const fields = [
      'rowCount',
      'primaryKeyCount',
      'foreignKeyCount',
      'uniqueConstraintCount',
      'checkConstraintCount',
      'constraintCount',
      'indexCount',
    ];
    for (const f of fields) {
      if (Object.prototype.hasOwnProperty.call(et, f) && et[f] !== at[f]) {
        tableMismatches.push({ table: t, kind: 'FIELD_MISMATCH', field: f, expected: et[f], actual: at[f] });
      }
    }
    if (Array.isArray(et.pkColumns) && JSON.stringify(et.pkColumns) !== JSON.stringify(at.pkColumns || [])) {
      tableMismatches.push({ table: t, kind: 'PK_COLUMNS_MISMATCH', expected: et.pkColumns, actual: at.pkColumns });
    }
    if (et.sha256 !== undefined) {
      if (et.sha256 !== at.sha256) {
        checksumMismatches++;
        tableMismatches.push({
          table: t,
          kind: 'CHECKSUM_MISMATCH',
          expected: et.sha256,
          actual: at.sha256,
          rowCount: at.rowCount,
        });
      }
    }
    mismatches.push(...tableMismatches);
    if (tableMismatches.length === 0) {
      tablesMatched++;
      rowsVerified += at.rowCount || 0;
    }
  }

  const ok = mismatches.length === 0 && missingTables.length === 0 && extraTables.length === 0;
  return {
    ok,
    match: ok,
    tablesExpected: expNames.length,
    tablesActual: actNames.length,
    tablesCompared,
    tablesMatched,
    rowsExpected: Object.values(expTables).reduce((s, t) => s + (t.rowCount || 0), 0),
    rowsActual: Object.values(actTables).reduce((s, t) => s + (t.rowCount || 0), 0),
    rowsVerified,
    checksumMismatches,
    totalForeignKeys: Object.values(actTables).reduce((s, t) => s + (t.foreignKeyCount || 0), 0),
    totalIndexes: Object.values(actTables).reduce((s, t) => s + (t.indexCount || 0), 0),
    totalConstraints: Object.values(actTables).reduce((s, t) => s + (t.constraintCount || 0), 0),
    missingTables,
    extraTables,
    mismatches,
  };
}

module.exports = {
  collectSnapshot,
  compareSnapshots,
  getPrimaryKeyColumns,
  canonicalValue,
  canonicalRow,
};
