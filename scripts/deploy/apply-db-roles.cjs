#!/usr/bin/env node
'use strict';

/**
 * R05 WP-C 最小权限角色应用 / SET ROLE 权限验证 / 清理回收工具。
 *
 * CLI：
 *   DB_HOST=127.0.0.1 DB_PORT=5432 DB_USER=postgres DB_PASSWORD=... \
 *     node scripts/deploy/apply-db-roles.cjs --db test_xxx --prefix r05_hse_ --verify [--cleanup-after-verify] [--report r.json] [--sql-out s.sql]
 *   node scripts/deploy/apply-db-roles.cjs --db test_xxx --prefix r05_hse_ --cleanup
 *
 * 生产角色名对应关系：--prefix hse_ => hse_app_runtime / hse_backup_reader / hse_migrator（生产由人工部署窗口执行）。
 */

const fs = require('fs');
const path = require('path');
const {
  assertSafeTargetDatabase,
  resolvePgEnv,
  requirePg,
  assertConnectedDatabase,
  assertIdentifier,
  quoteIdent,
  parseCliArgs,
  writeJsonFile,
  redactSecrets,
} = require('./lib/db-safety.cjs');

const GRANTS_SQL_PATH = path.resolve(__dirname, '../../deploy/db-roles/r05_least_privilege.sql');
const APPEND_ONLY_TABLES = new Set([
  'schema_migrations', 'token_blacklist', 'r04_hazard_transition_audit',
  'r04_biz_review_audit', 'r05_biz_review_audit', 'sys_operation_log', 'r05_migration_run_log',
]);

function roleNames(prefix = 'r05_hse_') {
  if (typeof prefix !== 'string' || !/^[a-z][a-z0-9_]*$/.test(prefix)) {
    throw new Error(`非法角色前缀: ${JSON.stringify(prefix)}（须匹配 ^[a-z][a-z0-9_]*$）`);
  }
  const names = {
    app: `${prefix}app_runtime`,
    backup: `${prefix}backup_reader`,
    migrator: `${prefix}migrator`,
  };
  for (const n of Object.values(names)) {
    if (n.length > 63) throw new Error(`角色名超过 63 字符: ${n}`);
  }
  return names;
}

function parseAllowDelete(input) {
  if (!input) return [];
  const arr = (Array.isArray(input) ? input : [input]).flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean);
  for (const t of arr) {
    assertIdentifier(t);
    if (APPEND_ONLY_TABLES.has(t)) throw new Error(`禁止将审计/账本/黑名单表 ${t} 加入运行 DELETE 白名单`);
  }
  return [...new Set(arr)];
}

async function assertRolesPreexistingSafe(client, names) {
  const list = Object.values(names);
  const r = await client.query('SELECT rolname, rolcanlogin, rolsuper, rolcreaterole FROM pg_roles WHERE rolname = ANY($1::text[])', [list]);
  const bad = r.rows.filter((x) => x.rolcanlogin || x.rolsuper || x.rolcreaterole);
  if (bad.length > 0) {
    const e = new Error(`目标角色名已被既有 LOGIN/SUPERUSER/CREATEROLE 角色占用，拒绝接管: ${bad.map((x) => x.rolname).join(', ')}`);
    e.code = 'ROLE_COLLISION_UNSAFE';
    throw e;
  }
  return r.rows.map((x) => x.rolname);
}

async function applyRoles(opts = {}, deps = {}) {
  const env = opts.env || process.env;
  const dbName = opts.dbName || opts.db;
  const prefix = opts.prefix || 'r05_hse_';
  const names = roleNames(prefix);
  const allowDelete = parseAllowDelete(opts.allowDelete || opts.allowDeleteTables);

  assertSafeTargetDatabase(dbName, { env, allowProduction: opts.allowProduction === true });
  const pgEnv = resolvePgEnv(env, { ...opts, database: dbName });
  const Client = deps.Client || requirePg().Client;
  const client = new Client({
    host: pgEnv.host, port: pgEnv.port, database: pgEnv.database, user: pgEnv.user,
    ...(pgEnv.password ? { password: pgEnv.password } : {}),
    connectionTimeoutMillis: 10000,
    application_name: 'r05-apply-db-roles',
  });
  const templateSql = fs.readFileSync(GRANTS_SQL_PATH, 'utf8');

  try {
    await client.connect();
    await assertConnectedDatabase(client, dbName, { env });
    await assertRolesPreexistingSafe(client, names);

    await client.query('BEGIN');
    try {
      await client.query('SELECT set_config($1, $2, true)', ['r05.role_prefix', prefix]);
      await client.query('SELECT set_config($1, $2, true)', ['r05.allow_delete_tables', allowDelete.join(',')]);
      await client.query(templateSql);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }

    const sqlPreview = `-- Executed on database: ${dbName}\nSET r05.role_prefix = '${prefix}';\nSET r05.allow_delete_tables = '${allowDelete.join(',')}';\n\n${templateSql}\n`;
    if (opts.sqlOut) {
      fs.mkdirSync(path.dirname(path.resolve(opts.sqlOut)), { recursive: true });
      fs.writeFileSync(opts.sqlOut, sqlPreview, 'utf8');
    }

    const roleRows = (await client.query(
      'SELECT rolname, rolcanlogin, rolsuper FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname',
      [Object.values(names)]
    )).rows;

    return {
      ok: true,
      action: 'apply',
      database: dbName,
      prefix,
      roleNames: names,
      allowDeleteTables: allowDelete,
      roles: roleRows,
      grantsSqlPath: GRANTS_SQL_PATH,
      sqlOut: opts.sqlOut || null,
    };
  } catch (err) {
    err.message = redactSecrets(err.message, [pgEnv.password]);
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

async function cleanupRoles(opts = {}, deps = {}) {
  const env = opts.env || process.env;
  const dbName = opts.dbName || opts.db;
  const prefix = opts.prefix || 'r05_hse_';
  const names = roleNames(prefix);

  assertSafeTargetDatabase(dbName, { env, allowProduction: opts.allowProduction === true });
  const pgEnv = resolvePgEnv(env, { ...opts, database: dbName });
  const Client = deps.Client || requirePg().Client;
  const client = new Client({
    host: pgEnv.host, port: pgEnv.port, database: pgEnv.database, user: pgEnv.user,
    ...(pgEnv.password ? { password: pgEnv.password } : {}),
    connectionTimeoutMillis: 10000,
    application_name: 'r05-cleanup-db-roles',
  });

  try {
    await client.connect();
    await assertConnectedDatabase(client, dbName, { env });

    await client.query('BEGIN');
    try {
      for (const rn of Object.values(names)) {
        const q = quoteIdent(rn);
        const exists = (await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1 AND NOT rolcanlogin', [rn])).rows.length > 0;
        if (!exists) continue;
        await client.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${q}`);
        await client.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${q}`);
        await client.query(`REVOKE ALL PRIVILEGES ON SCHEMA public FROM ${q}`);
        await client.query(`REVOKE ALL PRIVILEGES ON DATABASE ${quoteIdent(dbName)} FROM ${q}`);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }

    // DROP ROLE 需在独立语句逐个执行（不存在则跳过；仅删除本前缀推导的 NOLOGIN 组角色）
    const dropped = [];
    for (const rn of Object.values(names)) {
      const r = await client.query('SELECT rolname, rolcanlogin FROM pg_roles WHERE rolname = $1', [rn]);
      if (r.rows.length === 0) continue;
      if (r.rows[0].rolcanlogin) {
        const e = new Error(`拒绝 DROP 具备 LOGIN 属性的角色: ${rn}`);
        e.code = 'ROLE_LOGIN_PROTECTED';
        throw e;
      }
      await client.query(`DROP ROLE ${quoteIdent(rn)}`);
      dropped.push(rn);
    }

    const remaining = (await client.query(
      'SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])',
      [Object.values(names)]
    )).rows.map((x) => x.rolname);

    return { ok: remaining.length === 0, action: 'cleanup', database: dbName, prefix, roleNames: names, dropped, remaining };
  } catch (err) {
    err.message = redactSecrets(err.message, [pgEnv.password]);
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

/**
 * 使用 SET ROLE 实测各角色权限边界（所有正向写测试均 ROLLBACK，负向测试用 WHERE false 或立即失败的 DDL，零数据残留）。
 */
async function verifyLeastPrivilege(opts = {}, deps = {}) {
  const env = opts.env || process.env;
  const dbName = opts.dbName || opts.db;
  const prefix = opts.prefix || 'r05_hse_';
  const names = roleNames(prefix);

  assertSafeTargetDatabase(dbName, { env });
  const pgEnv = resolvePgEnv(env, { ...opts, database: dbName });
  const Client = deps.Client || requirePg().Client;
  const client = new Client({
    host: pgEnv.host, port: pgEnv.port, database: pgEnv.database, user: pgEnv.user,
    ...(pgEnv.password ? { password: pgEnv.password } : {}),
    connectionTimeoutMillis: 10000,
    application_name: 'r05-verify-db-roles',
  });

  const checks = [];
  const record = (id, pass, detail = '') => { checks.push({ id, pass: Boolean(pass), detail: String(detail).slice(0, 500) }); };

  const expectFailSqlstate = async (id, sql, expectedCode = '42501', params) => {
    try {
      await client.query(sql, params);
      record(id, false, `语句意外成功（预期 SQLSTATE ${expectedCode}）`);
    } catch (err) {
      record(id, err.code === expectedCode, `SQLSTATE=${err.code} msg=${err.message}`);
    } finally {
      await client.query('ROLLBACK').catch(() => {});
    }
  };

  const setRoleChecked = async (roleName) => {
    await client.query('RESET ROLE');
    await client.query(`SET ROLE ${quoteIdent(roleName)}`);
    const r = await client.query(
      'SELECT current_user AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_super'
    );
    return r.rows[0].cu === roleName && r.rows[0].is_super === false;
  };

  let rowCountBefore = null;
  let rowCountAfter = null;

  try {
    await client.connect();
    await assertConnectedDatabase(client, dbName, { env });
    rowCountBefore = Number((await client.query('SELECT count(*)::int AS n FROM public.r04_grid_inspection_records')).rows[0].n);

    const hasReviewAudit = Boolean((await client.query(`SELECT to_regclass('public.r05_biz_review_audit') AS reg`)).rows[0].reg);
    const hasR04ReviewAudit = Boolean((await client.query(`SELECT to_regclass('public.r04_biz_review_audit') AS reg`)).rows[0].reg);
    const hasEmp = Boolean((await client.query(`SELECT to_regclass('public.employee') AS reg`)).rows[0].reg);

    // --- app_runtime ---
    record('app.set_role_effective_non_superuser', await setRoleChecked(names.app), names.app);
    await client.query('SELECT count(*) FROM public.schema_migrations');
    record('app.select_schema_migrations', true, 'SELECT granted');
    await client.query('SELECT count(*) FROM public.r04_grid_inspection_records');
    record('app.select_business_table', true, 'SELECT granted');

    // 正向 INSERT/UPDATE 在事务内完成后 ROLLBACK
    await client.query('BEGIN');
    try {
      const empCond = hasEmp ? '(SELECT id FROM public.employee ORDER BY id LIMIT 1)' : '1';
      const ins = await client.query(
        `INSERT INTO public.r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content)
         VALUES ($1, 'r05lp', ${empCond}, now(), 'r05 least-privilege test') RETURNING id`,
        [`r05-wpc-lp-${Date.now()}`]
      );
      const newId = ins.rows[0].id;
      const upd = await client.query('UPDATE public.r04_grid_inspection_records SET content = $1 WHERE id = $2', ['r05-lp-updated', newId]);
      const chk = await client.query('SELECT content FROM public.r04_grid_inspection_records WHERE id = $1', [newId]);
      const ok = upd.rowCount === 1 && chk.rows[0] && chk.rows[0].content === 'r05-lp-updated';
      await client.query('ROLLBACK');
      record('app.insert_update_business_in_rolled_back_tx', ok, `inserted id=${newId} then rolled back`);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      record('app.insert_update_business_in_rolled_back_tx', false, `${err.code}: ${err.message}`);
    }

    await expectFailSqlstate('app.no_create_table_ddl', 'CREATE TABLE public.r05_lp_forbidden_create (id int)');
    await expectFailSqlstate('app.no_drop_table_ddl', 'DROP TABLE public.hazards');
    await expectFailSqlstate('app.no_insert_schema_migrations', `INSERT INTO public.schema_migrations (version, name, sha256, execution_ms) VALUES ('999', 'x', 'a', 0)`);
    await expectFailSqlstate('app.no_update_audit_table', 'UPDATE public.r04_hazard_transition_audit SET comment = comment WHERE false');
    await expectFailSqlstate('app.no_delete_audit_table', 'DELETE FROM public.r04_hazard_transition_audit WHERE false');
    await expectFailSqlstate('app.no_delete_token_blacklist', 'DELETE FROM public.token_blacklist WHERE false');
    if (hasReviewAudit) {
      await expectFailSqlstate('app.no_update_r05_biz_review_audit', 'UPDATE public.r05_biz_review_audit SET ' + (await firstTextColumn(client, 'r05_biz_review_audit')) + ' = ' + (await firstTextColumn(client, 'r05_biz_review_audit')) + ' WHERE false');
      await expectFailSqlstate('app.no_delete_r05_biz_review_audit', 'DELETE FROM public.r05_biz_review_audit WHERE false');
    }
    if (hasR04ReviewAudit) {
      await expectFailSqlstate('app.no_update_r04_biz_review_audit', 'UPDATE public.r04_biz_review_audit SET ' + (await firstTextColumn(client, 'r04_biz_review_audit')) + ' = ' + (await firstTextColumn(client, 'r04_biz_review_audit')) + ' WHERE false');
      await expectFailSqlstate('app.no_delete_r04_biz_review_audit', 'DELETE FROM public.r04_biz_review_audit WHERE false');
    }
    await client.query('RESET ROLE');

    // --- backup_reader ---
    record('backup.set_role_effective_non_superuser', await setRoleChecked(names.backup), names.backup);
    const bSel = await client.query('SELECT count(*)::int AS n FROM public.hazards');
    record('backup.select_business_table', Number.isInteger(bSel.rows[0].n), `rows=${bSel.rows[0].n}`);
    await expectFailSqlstate('backup.no_insert', `INSERT INTO public.hazards (description) VALUES ('r05-lp-probe')`);
    await expectFailSqlstate('backup.no_update', 'UPDATE public.hazards SET description = description WHERE false');
    await expectFailSqlstate('backup.no_delete', 'DELETE FROM public.hazards WHERE false');
    await expectFailSqlstate('backup.no_ddl_create', 'CREATE TABLE public.r05_lp_backup_forbidden (id int)');
    await client.query('RESET ROLE');

    rowCountAfter = Number((await client.query('SELECT count(*)::int AS n FROM public.r04_grid_inspection_records')).rows[0].n);
    record('no_residue_row_count_unchanged', rowCountBefore === rowCountAfter, `before=${rowCountBefore} after=${rowCountAfter}`);

    const passCount = checks.filter((c) => c.pass).length;
    return {
      ok: passCount === checks.length,
      database: dbName,
      prefix,
      roleNames: names,
      checks,
      total: checks.length,
      pass: passCount,
      fail: checks.length - passCount,
      hasReviewAuditTable: hasReviewAudit,
      rowCountBefore,
      rowCountAfter,
    };
  } catch (err) {
    await client.query('RESET ROLE').catch(() => {});
    throw err;
  } finally {
    await client.query('RESET ROLE').catch(() => {});
    await client.end().catch(() => {});
  }
}

async function firstTextColumn(client, table) {
  const r = await client.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema='public' AND table_name=$1 AND data_type IN ('character varying', 'text') ORDER BY ordinal_position LIMIT 1`,
    [table]
  );
  if (!r.rows[0]) throw new Error(`表 ${table} 无文本列可用于 SET 自检`);
  return quoteIdent(r.rows[0].column_name);
}

function main() {
  const a = parseCliArgs();
  const opts = {
    dbName: a.db,
    host: a.host,
    port: a.port,
    user: a.user,
    prefix: a.prefix || 'r05_hse_',
    allowDelete: a['allow-delete'],
    sqlOut: a['sql-out'],
    report: a.report,
  };

  const run = async () => {
    if (a.cleanup) return cleanupRoles(opts);
    const applied = await applyRoles(opts);
    if (a.verify) {
      try {
        const verified = await verifyLeastPrivilege(opts);
        const out = { ...applied, verification: verified, ok: applied.ok && verified.ok };
        if (opts.report) writeJsonFile(opts.report, out);
        if (a['cleanup-after-verify']) out.cleanup = await cleanupRoles(opts);
        return out;
      } catch (err) {
        if (a['cleanup-after-verify']) {
          try { await cleanupRoles(opts); } catch (_) { /* best effort */ }
        }
        throw err;
      }
    }
    if (opts.report) writeJsonFile(opts.report, applied);
    return applied;
  };

  return run().then(
    (r) => {
      console.log(JSON.stringify(r, null, 2));
      if (!r.ok) process.exitCode = 1;
    },
    (err) => {
      console.log(JSON.stringify({
        ok: false, code: err.code || 'ERROR',
        error: redactSecrets(err.message || String(err), [process.env.DB_PASSWORD, process.env.PGPASSWORD]),
      }, null, 2));
      process.exitCode = 1;
    }
  );
}

if (require.main === module) main();

module.exports = { roleNames, applyRoles, cleanupRoles, verifyLeastPrivilege, GRANTS_SQL_PATH };
