#!/usr/bin/env node
'use strict';

/**
 * R05 WP-C 数据库安全门禁与进程/标识符安全工具。
 * - 默认（演练/测试）仅允许连接 test_ 前缀数据库（大小写敏感），并额外拦截已知生产库名及其变形。
 * - 唯一例外：连接维护库 postgres 仅用于 CREATE/DROP test_* 数据库与读取 pg_database（allowMaintenance）。
 * - 非 test_ 库只有在同时提供 CLI --allow-production 与 CONFIRM_PROD_DB_NAME === dbName 时才放行（本轮 AI 绝不使用）。
 * - 所有子进程均通过 spawnSync/execFileSync 数组参数调用（shell: false），密码只经 PGPASSWORD 环境变量传递。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync, execFileSync } = require('child_process');

const SYSTEM_DBS = new Set(['postgres', 'template0', 'template1']);
const KNOWN_PROD_DB_NAMES = new Set([
  'safety_dashboard',
  'hse_db',
  'ningjin_hse',
  'simple_web_app',
]);
const STRICT_IDENT_RE = /^[a-z_][a-z0-9_]*$/;
const DB_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const MIGRATION_ADVISORY_LOCK_KEY = 781005060;

const BOOLEAN_FLAGS = new Set([
  'dry-run', 'dry-gate-only', 'allow-nonempty', 'replace', 'with-base', 'include-r03-001',
  'with-r04-baseline', 'require-empty-baseline',
  'allow-production', 'strict', 'cleanup', 'help', 'include-disabled', 'verify-all',
]);

class DbSafetyError extends Error {
  constructor(message, code = 'DB_SAFETY_GATE') {
    super(`[DB_SAFETY_GATE] ${message}`);
    this.name = 'DbSafetyError';
    this.code = code;
  }
}

function isProdLikeName(dbName) {
  const lower = dbName.toLowerCase();
  const stripped = lower.startsWith('test_') ? lower.slice(5) : lower;
  if (KNOWN_PROD_DB_NAMES.has(lower) || KNOWN_PROD_DB_NAMES.has(stripped)) return true;
  if (lower.startsWith('safety_dashboard') || stripped.startsWith('safety_dashboard')) return true;
  if (lower.startsWith('ningjin_hse') || stripped.startsWith('ningjin_hse')) return true;
  if (/^(prod|production)(_|$)/i.test(lower) || /^(prod|production)(_|$)/i.test(stripped)) return true;
  return false;
}

/**
 * @param {string} dbName
 * @param {{ allowProduction?: boolean, confirmProdDbName?: string, env?: object, allowMaintenance?: boolean }} opts
 */
function assertSafeTargetDatabase(dbName, opts = {}) {
  const env = opts.env || process.env;
  if (typeof dbName !== 'string' || !dbName || dbName.trim() !== dbName || !DB_NAME_RE.test(dbName)) {
    throw new DbSafetyError(`数据库名非法或未显式提供: ${JSON.stringify(dbName)}`);
  }

  if (opts.allowMaintenance === true) {
    if (dbName !== 'postgres') {
      throw new DbSafetyError(`维护连接仅允许数据库 postgres（当前: ${dbName}），且不得用于业务读写`, 'MAINTENANCE_DB_SCOPE');
    }
    return { dbName, mode: 'maintenance' };
  }

  const prodGateGranted = opts.allowProduction === true
    && (opts.confirmProdDbName !== undefined ? opts.confirmProdDbName : env.CONFIRM_PROD_DB_NAME) === dbName
    && env.CONFIRM_PROD_DB_NAME === dbName;

  if (prodGateGranted) {
    if (SYSTEM_DBS.has(dbName)) {
      throw new DbSafetyError(`系统维护库 ${dbName} 不得作为迁移/备份/恢复业务目标库`);
    }
    return { dbName, mode: 'production-explicit' };
  }

  if (!dbName.startsWith('test_') || dbName.length <= 5) {
    throw new DbSafetyError(
      `拒绝在非 test_ 前缀数据库执行操作: ${dbName}。测试/演练必须显式使用 test_ 前缀；生产操作需人工同时具备 --allow-production 与 CONFIRM_PROD_DB_NAME`
    );
  }
  if (isProdLikeName(dbName)) {
    throw new DbSafetyError(`数据库名命中已知生产库黑名单或疑似伪装名，拒绝连接: ${dbName}`);
  }
  return { dbName, mode: 'test' };
}

function assertSafeDbNameOnly(dbName) {
  if (typeof dbName !== 'string' || !STRICT_IDENT_RE.test(dbName) || dbName.length > 63) {
    throw new Error(`非法 SQL 数据库/角色标识符: ${JSON.stringify(dbName)}`);
  }
  return dbName;
}

function assertIdentifier(name) {
  if (typeof name !== 'string' || !STRICT_IDENT_RE.test(name) || name.length > 63) {
    throw new Error(`非法 SQL 标识符（必须匹配 ^[a-z_][a-z0-9_]*$ 且 <=63 字符）: ${JSON.stringify(name)}`);
  }
  return name;
}

function quoteIdent(name) {
  // R27: 目录回读的 schema/table 名称可能含中文等非 ASCII 字符（生产库存在中文表名）。
  // 对标识符做完整双引号转义而不是限定 ASCII 白名单，仍禁止 NUL、空值与超过 PostgreSQL 63 字节上限的名称。
  if (typeof name !== 'string' || name.length === 0 || name.includes('\0') || Buffer.byteLength(name, 'utf8') > 63) {
    throw new Error(`非法 SQL 标识符（必须非空、不含 NUL 且 UTF-8 字节数 <=63）: ${JSON.stringify(name)}`);
  }
  return `"${name.replace(/"/g, '""')}"`;
}

function quoteQualified(parts) {
  const arr = Array.isArray(parts) ? parts : String(parts).split('.');
  return arr.map(quoteIdent).join('.');
}

function assertLiteralValue(value, label = 'constant') {
  if (value === null) return value;
  const t = typeof value;
  if (t === 'number' && Number.isFinite(value)) return value;
  if (t === 'boolean') return value;
  if (t === 'string' && value.length <= 500) return value;
  throw new Error(`常量 ${label} 仅允许 string(<=500)/number/finite/boolean/null，禁止原始 SQL 片段`);
}

function resolvePgEnv(env = process.env, opts = {}) {
  const dbName = opts.database || env.DB_NAME || env.MIGRATION_DB_NAME || env.PGDATABASE;
  const gateOpts = {
    allowProduction: opts.allowProduction === true,
    confirmProdDbName: opts.confirmProdDbName,
    env,
    allowMaintenance: opts.allowMaintenance === true,
  };
  assertSafeTargetDatabase(dbName, gateOpts);

  const host = opts.host !== undefined ? opts.host : (env.DB_HOST || env.PGHOST);
  if (typeof host !== 'string' || !host.trim() || /\s/.test(host) || /['"\\;]/.test(host)) {
    throw new DbSafetyError(`连接 host 必须显式提供且不含空白/引号/分号（DB_HOST 或 --host，当前: ${JSON.stringify(host)}）`, 'DB_HOST_REQUIRED');
  }
  const rawPort = opts.port !== undefined ? opts.port : (env.DB_PORT || env.PGPORT || 5432);
  const port = typeof rawPort === 'number' ? rawPort : Number(String(rawPort).trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new DbSafetyError(`非法端口: ${JSON.stringify(rawPort)}`, 'DB_PORT_INVALID');
  }
  const user = opts.user || env.DB_USER || env.PGUSER || 'postgres';
  if (typeof user !== 'string' || !user.trim() || /['"\s]/.test(user)) {
    throw new DbSafetyError(`非法数据库用户名: ${JSON.stringify(user)}`, 'DB_USER_INVALID');
  }
  const password = opts.password !== undefined ? opts.password : (env.DB_PASSWORD !== undefined ? env.DB_PASSWORD : env.PGPASSWORD);

  const childEnv = buildChildEnv(env, password);
  const conninfo = makeConninfo({ host, port, user, database: dbName });
  return { host: host.trim(), port, database: dbName, user, password, env: childEnv, conninfo };
}

function makeConninfo({ host, port, user, database }) {
  const esc = (v) => `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  // 明确不包含 password
  return `host=${esc(host)} port=${esc(port)} user=${esc(user)} dbname=${esc(database)}`;
}

function buildChildEnv(env = process.env, password) {
  const out = { ...env };
  // 清除可能重定向 libpq 连接的环境变量，确保 --dbname/-h/-p/-U 参数为唯一连接来源
  for (const k of ['PGSERVICE', 'PGSERVICEFILE', 'PGHOST', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGPASSFILE', 'PGOPTIONS']) {
    delete out[k];
  }
  out.PGCLIENTENCODING = 'UTF8';
  if (password !== undefined && password !== null && String(password).length > 0) {
    out.PGPASSWORD = String(password);
  } else {
    delete out.PGPASSWORD;
  }
  return out;
}

function redactSecrets(input, secrets = []) {
  let text = input === undefined || input === null ? '' : String(input);
  for (const s of secrets) {
    if (s !== undefined && s !== null && String(s).length > 0) {
      text = text.split(String(s)).join('***REDACTED***');
    }
  }
  text = text
    .replace(/(postgres(?:ql)?:\/\/[^:\s/@]+:)([^@\s]+)(@)/gi, '$1***REDACTED***$3')
    .replace(/(password\s*=\s*)('[^']*'|[^\s'";,]+)/gi, '$1***REDACTED***')
    .replace(/((?:PGPASSWORD|DB_PASSWORD)\s*[=:]\s*)('[^']*'|"[^"]*"|\S+)/gi, '$1***REDACTED***');
  return text;
}

function resolvePgTool(toolName, env = process.env) {
  if (!['psql', 'pg_dump', 'pg_restore', 'pg_isready'].includes(toolName)) {
    throw new Error(`不允许的 PostgreSQL 工具名: ${toolName}`);
  }
  const exe = process.platform === 'win32' ? `${toolName}.exe` : toolName;
  const candidates = [];
  if (env.PG_BIN_DIR) candidates.push(path.join(env.PG_BIN_DIR, exe));
  candidates.push(path.join('D:\\PostgreSQL\\17\\bin', exe));
  candidates.push(path.join('C:\\Program Files\\PostgreSQL\\17\\bin', exe));
  for (const p of candidates) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch (_) { /* ignore */ }
  }
  return exe;
}

/**
 * 同步运行 PostgreSQL CLI 工具；从不使用 shell，从不把密码放进 argv。
 * @param {string} toolName
 * @param {string[]} args
 * @param {{ env?: object, password?: string, timeoutMs?: number, check?: boolean, spawnSyncImpl?: Function }} opts
 */
function runTool(toolName, args, opts = {}) {
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) {
    throw new Error('runTool args 必须为字符串数组');
  }
  const password = opts.password !== undefined ? opts.password : opts.env && opts.env.PGPASSWORD;
  const childEnv = buildChildEnv(opts.env || process.env, password);
  const bin = resolvePgTool(toolName, childEnv);
  const spawnImpl = opts.spawnSyncImpl || spawnSync;
  const started = Date.now();
  const r = spawnImpl(bin, args, {
    env: childEnv,
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    timeout: opts.timeoutMs || 180000,
  });
  const durationMs = Date.now() - started;
  const status = typeof r.status === 'number' ? r.status : -1;
  const stderr = redactSecrets(r.stderr || (r.error ? r.error.message : ''), [password]);
  const stdout = typeof r.stdout === 'string' ? r.stdout : '';
  if (opts.check !== false && (r.error || status !== 0)) {
    const err = new Error(`[pg-tool] ${toolName} 执行失败 (exit=${status}): ${stderr.trim().slice(-3000) || stdout.trim().slice(-2000)}`);
    err.code = 'PG_TOOL_FAILED';
    err.tool = toolName;
    err.exitCode = status;
    err.stderr = stderr;
    err.durationMs = durationMs;
    throw err;
  }
  return { status, stdout, stderr, durationMs, bin, args: args.map((a) => redactSecrets(a, [password])) };
}

function requirePg() {
  try {
    return require(path.resolve(__dirname, '../../../server/node_modules/pg'));
  } catch (_) {
    return require('pg');
  }
}

async function assertConnectedDatabase(client, expectedDbName, gateOpts = {}) {
  assertSafeTargetDatabase(expectedDbName, gateOpts);
  const r = await client.query('SELECT current_database() AS db_name, current_user AS db_user, inet_server_port() AS server_port');
  const actual = r.rows[0] && r.rows[0].db_name;
  if (actual !== expectedDbName) {
    throw new DbSafetyError(`连接后核验失败：current_database()=${actual} 与期望 ${expectedDbName} 不一致，立即中止`);
  }
  return r.rows[0];
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function parseCliArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const body = token.slice(2);
      const eq = body.indexOf('=');
      if (eq !== -1) {
        setArg(out, body.slice(0, eq), body.slice(eq + 1));
      } else if (BOOLEAN_FLAGS.has(body)) {
        out[body] = true;
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        setArg(out, body, argv[++i]);
      } else {
        out[body] = true;
      }
    } else {
      out._.push(token);
    }
  }
  return out;
}

function setArg(out, key, value) {
  if (Object.prototype.hasOwnProperty.call(out, key)) {
    if (Array.isArray(out[key])) out[key].push(value);
    else out[key] = [out[key], value];
  } else {
    out[key] = value;
  }
}

function writeJsonFile(filePath, data) {
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8' });
}

function buildPgClientConfig(pgEnv, extra = {}) {
  const cfg = {
    host: pgEnv.host,
    port: pgEnv.port,
    database: pgEnv.database,
    user: pgEnv.user,
    max: 1,
    connectionTimeoutMillis: 10000,
    application_name: extra.application_name || 'r05-db-script',
  };
  if (pgEnv.password !== undefined && pgEnv.password !== null && String(pgEnv.password).length > 0) {
    cfg.password = String(pgEnv.password);
  }
  return cfg;
}

module.exports = {
  DbSafetyError,
  SYSTEM_DBS,
  KNOWN_PROD_DB_NAMES,
  MIGRATION_ADVISORY_LOCK_KEY,
  assertSafeTargetDatabase,
  assertSafeDbNameOnly,
  assertIdentifier,
  quoteIdent,
  quoteQualified,
  assertLiteralValue,
  isProdLikeName,
  resolvePgEnv,
  makeConninfo,
  buildChildEnv,
  buildPgClientConfig,
  redactSecrets,
  resolvePgTool,
  runTool,
  requirePg,
  assertConnectedDatabase,
  sha256Buffer,
  sha256File,
  parseCliArgs,
  writeJsonFile,
  // 便于白盒测试证明门禁先于子进程执行
  _spawnSync: spawnSync,
  _execFileSync: execFileSync,
};
