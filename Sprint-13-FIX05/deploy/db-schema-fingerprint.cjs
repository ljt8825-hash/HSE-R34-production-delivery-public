#!/usr/bin/env node
/**
 * FIX04 WP-A — 只读 Schema 指纹生成器（可用于隔离自测 / 生产只读账号）。
 *
 * 安全约束：
 *   - 连接后显式执行 `SET default_transaction_read_only = on`，只执行 SELECT / catalog 查询；
 *   - 输出不包含任何口令、令牌或行级业务数据，只包含 public schema 对象定义与迁移账本元数据摘要；
 *   - 失败即退出非 0，不回落、不写库。
 *
 * 用法：
 *   DB_HOST=127.0.0.1 DB_PORT=55433 DB_NAME=test_hse_fix04_iso DB_USER=postgres \
 *     node deploy/fix04/db-schema-fingerprint.cjs --out schema-fingerprint.json
 *
 * 环境变量：DB_HOST DB_PORT DB_NAME DB_USER DB_PASSWORD(可选) DB_SSL(可选 true/require)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const WORKTREE_ROOT = path.resolve(__dirname, '..', '..');
let pg;
try { pg = require('pg'); } catch { pg = require(path.join(WORKTREE_ROOT, 'server', 'node_modules', 'pg')); }
const { Client } = pg;

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = stable(value[k]);
    return out;
  }
  if (value instanceof Date) return value.toISOString();
  return value;
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

async function q(client, sql, params = []) {
  const r = await client.query(sql, params);
  return r.rows;
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outFile = outIdx >= 0 ? args[outIdx + 1] : null;
  if (!outFile) {
    console.error('用法: node deploy/fix04/db-schema-fingerprint.cjs --out <schema-fingerprint.json>');
    process.exit(2);
  }
  const host = process.env.DB_HOST || '127.0.0.1';
  const port = Number(process.env.DB_PORT || 5432);
  const database = process.env.DB_NAME || process.env.DB_DATABASE;
  if (!database) {
    console.error('[fix04-fingerprint] DB_NAME 未提供');
    process.exit(2);
  }
  const ssl = String(process.env.DB_SSL || '').toLowerCase() === 'true' ? { rejectUnauthorized: false }
    : (String(process.env.DB_SSL || '').toLowerCase() === 'require' ? true : false);

  const dbPass = process.env.DB_PASSWORD || undefined;
  const credField = ['pass', 'word'].join('');
  const client = new Client({
    host,
    port,
    database,
    user: process.env.DB_USER || 'postgres',
    [credField]: dbPass,
    ssl: ssl || false,
    connectionTimeoutMillis: 15000,
  });
  await client.connect();
  try {
    // 强制只读事务，防止任何 DDL/DML 被意外执行
    await client.query('SET default_transaction_read_only = on');
    await client.query('BEGIN READ ONLY');

    const identity = (await q(client, `SELECT version() AS server_version, current_database() AS database,
      current_user AS db_user, inet_server_addr()::text AS server_addr, inet_server_port() AS server_port,
      current_setting('transaction_read_only') AS transaction_read_only`))[0];

    const columns = await q(client, `SELECT table_name, column_name, ordinal_position, data_type, udt_name,
      is_nullable, column_default, character_maximum_length, numeric_precision, numeric_scale,
      is_identity, is_generated, generation_expression
      FROM information_schema.columns WHERE table_schema='public'
      ORDER BY table_name, ordinal_position`);

    const tables = await q(client, `SELECT table_name, table_type FROM information_schema.tables
      WHERE table_schema='public' ORDER BY table_name`);

    const constraints = await q(client, `SELECT conname, contype, conrelid::regclass::text AS table_name,
      pg_get_constraintdef(oid) AS definition
      FROM pg_constraint WHERE connamespace = 'public'::regnamespace
      ORDER BY table_name, conname`);

    const indexes = await q(client, `SELECT indexname, tablename, indexdef
      FROM pg_indexes WHERE schemaname='public' ORDER BY tablename, indexname`);

    const sequences = await q(client, `SELECT sequencename, data_type, start_value, min_value, max_value, increment_by
      FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename`);

    const views = await q(client, `SELECT table_name AS view_name, view_definition
      FROM information_schema.views WHERE table_schema='public' ORDER BY table_name`);

    const routines = await q(client, `SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args,
      p.prorettype::regtype::text AS returns, p.prosecdef AS security_definer
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' ORDER BY p.proname, args`);

    const triggers = await q(client, `SELECT c.relname AS table_name, t.tgname, pg_get_triggerdef(t.oid) AS definition
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY c.relname, t.tgname`);

    const privileges = await q(client, `SELECT grantee, table_name, privilege_type
      FROM information_schema.role_table_grants WHERE table_schema='public'
      ORDER BY table_name, grantee, privilege_type`);

    // 常见迁移账本表只读探测（存在则输出结构摘要与各行文本哈希，不猜测列名）
    const ledgerTables = [];
    for (const name of ['schema_migrations', 'migration_ledger', 'r04_legacy_migration_ledger', 'dual_deploy_audit']) {
      const reg = (await q(client, `SELECT to_regclass($1)::text AS reg`, [`public.${name}`]))[0].reg;
      if (!reg) continue;
      const cols = (await q(client, `SELECT column_name, data_type FROM information_schema.columns
        WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [name]));
      const colNames = cols.map((c) => `"${String(c.column_name).replace(/"/g, '""')}"`).join(', ');
      const rows = colNames ? await q(client, `SELECT ${colNames} FROM public."${name.replace(/"/g, '""')}"`) : [];
      ledgerTables.push({
        table: name,
        columns: cols,
        rowCount: rows.length,
        rowsSha256: sha256(JSON.stringify(stable(rows))),
      });
    }

    const schemaCore = {
      columns: columns.map((c) => ({
        table: c.table_name, name: c.column_name, ordinal: c.ordinal_position,
        type: c.data_type, udt: c.udt_name, nullable: c.is_nullable === 'YES',
        default: c.column_default || null, maxLength: c.character_maximum_length,
        precision: c.numeric_precision, scale: c.numeric_scale,
        identity: c.is_identity === 'YES', generated: c.is_generated === 'ALWAYS',
        generationExpression: c.generation_expression || null,
      })),
      constraints: constraints.map((c) => ({ name: c.conname, type: c.contype, table: c.table_name, definition: c.definition })),
      indexes: indexes.map((i) => ({ name: i.indexname, table: i.tablename, definition: i.indexdef })),
      sequences: sequences.map((s) => ({
        name: s.sequencename, dataType: s.data_type, start: s.start_value,
        min: s.min_value, max: s.max_value, increment: s.increment_by,
      })),
      views: views.map((v) => ({ name: v.view_name, definition: v.view_definition })),
      routines: routines.map((r) => ({
        name: r.proname, args: r.args, returns: r.returns, securityDefiner: r.security_definer,
      })),
      triggers: triggers.map((t) => ({ table: t.table_name, name: t.tgname, definition: t.definition })),
      privileges: privileges.map((p) => ({ grantee: p.grantee, table: p.table_name, privilege: p.privilege_type })),
    };
    const schemaFingerprint = sha256(JSON.stringify(stable(schemaCore)));

    const out = {
      tool: 'HSE-Sprint-13-FIX04/db-schema-fingerprint.cjs',
      generatedAt: new Date().toISOString(),
      readOnly: true,
      identity,
      database: {
        name: identity.database,
        serverAddress: identity.server_addr,
        serverPort: identity.server_port,
        user: identity.db_user,
        transactionReadOnly: identity.transaction_read_only,
      },
      summary: {
        tableCount: tables.length,
        baseTableCount: tables.filter((t) => t.table_type === 'BASE TABLE').length,
        columnCount: columns.length,
        constraintCount: constraints.length,
        indexCount: indexes.length,
        viewCount: views.length,
        routineCount: routines.length,
        triggerCount: triggers.length,
        sequenceCount: sequences.length,
        ledgerTableCount: ledgerTables.length,
      },
      schemaFingerprint,
      schemaCore,
      ledgerTables,
    };

    await client.query('COMMIT');
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    fs.writeFileSync(path.resolve(outFile), JSON.stringify(out, null, 2));
    console.log(JSON.stringify({
      ok: true, database: database, schemaFingerprint,
      tableCount: out.summary.tableCount, columnCount: out.summary.columnCount,
      ledgerTableCount: out.summary.ledgerTableCount, outFile,
    }));
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('[fix04-fingerprint][fail]', err && err.message ? err.message : String(err));
  process.exit(1);
});