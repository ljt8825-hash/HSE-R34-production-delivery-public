'use strict';

/**
 * R05 WP-C 纯函数数据库连接池配置与降级策略模块。
 * 不加载 dotenv、不读取 .env、不创建连接池，供 Integration Owner 在 server/config/db.js 中显式接入。
 *
 * 已核实 node-pg 行为（server/node_modules/pg/lib/client.js:549、connection-parameters.js:121-124）：
 *   - `statement_timeout`（毫秒整数）通过启动包下发给 PostgreSQL 服务端，超时 SQLSTATE = 57014；
 *   - `query_timeout` 是 node-pg 客户端定时器（触发 "Query read timeout"，不取消服务端语句）；
 *   - 因此默认 `query_timeout = statement_timeout + 5000ms`，确保服务端先取消并返回 57014，客户端定时器仅作兜底。
 */

function parseIntStrict(raw, defaultValue, label) {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw)) throw new Error(`${label} 必须是整数，收到: ${raw}`);
    return raw;
  }
  const s = String(raw).trim();
  if (!/^-?\d+$/.test(s)) throw new Error(`${label} 必须是整数字符串，收到: ${JSON.stringify(raw)}`);
  const n = Number(s);
  if (!Number.isSafeInteger(n)) throw new Error(`${label} 超出安全整数范围: ${s}`);
  return n;
}

function firstNonEmpty(...vals) {
  for (const v of vals) {
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  return undefined;
}

function sanitizeApplicationName(raw) {
  if (raw === undefined || raw === null || raw === '') return 'hse-api';
  const cleaned = String(raw).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
  return cleaned || 'hse-api';
}

/**
 * @param {object} [env=process.env]
 * @returns {object} node-pg Pool 配置
 */
function buildPgPoolConfig(env = process.env) {
  const maxRaw = parseIntStrict(env.DB_POOL_MAX, 20, 'DB_POOL_MAX');
  const max = Math.min(100, Math.max(2, maxRaw));

  const idleRaw = parseIntStrict(env.DB_IDLE_TIMEOUT_MS, 30000, 'DB_IDLE_TIMEOUT_MS');
  const idleTimeoutMillis = Math.max(1000, idleRaw);

  const connRaw = parseIntStrict(env.DB_CONNECTION_TIMEOUT_MS, 5000, 'DB_CONNECTION_TIMEOUT_MS');
  const connectionTimeoutMillis = Math.max(500, connRaw);

  const keepAliveDelayRaw = parseIntStrict(env.DB_KEEPALIVE_INITIAL_DELAY_MS, 10000, 'DB_KEEPALIVE_INITIAL_DELAY_MS');
  const keepAliveInitialDelayMillis = Math.max(1000, keepAliveDelayRaw);

  const stRaw = parseIntStrict(env.DB_STATEMENT_TIMEOUT_MS, 15000, 'DB_STATEMENT_TIMEOUT_MS');
  if (stRaw <= 0) {
    throw new Error(`DB_STATEMENT_TIMEOUT_MS 必须为正整数毫秒（0 会关闭超时保护，已拒绝），收到: ${stRaw}`);
  }
  const statementTimeout = stRaw;

  let queryTimeout;
  if (env.DB_QUERY_TIMEOUT_MS !== undefined && env.DB_QUERY_TIMEOUT_MS !== '') {
    queryTimeout = parseIntStrict(env.DB_QUERY_TIMEOUT_MS, statementTimeout + 5000, 'DB_QUERY_TIMEOUT_MS');
    if (queryTimeout <= statementTimeout) {
      throw new Error(`DB_QUERY_TIMEOUT_MS(${queryTimeout}) 必须大于 DB_STATEMENT_TIMEOUT_MS(${statementTimeout})，否则客户端超时抢先且服务端查询不被取消`);
    }
  } else {
    queryTimeout = statementTimeout + 5000;
  }

  const port = parseIntStrict(env.DB_PORT !== undefined && env.DB_PORT !== '' ? env.DB_PORT : env.PGPORT, 5432, 'DB_PORT');
  if (port < 1 || port > 65535) throw new Error(`DB_PORT 超出有效端口范围 (1..65535): ${port}`);

  const database = firstNonEmpty(env.DB_NAME, env.DB_DATABASE, env.POSTGRES_DB, env.PGDATABASE);
  if (!database) {
    throw new Error('数据库名必须显式提供（DB_NAME / DB_DATABASE / POSTGRES_DB），拒绝隐式默认到 safety_dashboard');
  }
  const host = firstNonEmpty(env.DB_HOST, env.PGHOST) || '127.0.0.1';
  const user = firstNonEmpty(env.DB_USER, env.PGUSER) || 'postgres';

  const config = {
    host,
    port,
    database,
    user,
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis,
    keepAlive: env.DB_KEEPALIVE !== 'false',
    keepAliveInitialDelayMillis,
    application_name: sanitizeApplicationName(env.DB_APPLICATION_NAME),
    statement_timeout: statementTimeout,
    query_timeout: queryTimeout,
    client_encoding: 'UTF8',
  };

  const password = env.DB_PASSWORD !== undefined ? env.DB_PASSWORD : env.PGPASSWORD;
  if (password !== undefined && password !== null && String(password).length > 0) {
    config.password = String(password);
  }

  return config;
}

/**
 * 是否允许旧的内存降级夹具。
 * HSE-R11-WP-B：默认一律禁止（fail-closed）；仅允许 Jest 单元测试环境在显式开启
 * DB_ALLOW_MEMORY_FALLBACK=true 时走历史内存夹具，生产/开发/预发布永不降级到内存。
 * DB_DISABLE_MEMORY_FALLBACK=true 优先级最高，任何环境都禁用。
 */
function shouldAllowMemoryFallback(env = process.env) {
  if (env.DB_DISABLE_MEMORY_FALLBACK === 'true') return false;
  if (env.NODE_ENV === 'production') return false;
  return env.NODE_ENV === 'test' && env.DB_ALLOW_MEMORY_FALLBACK === 'true';
}

/**
 * 校验数据库环境变量配置；只返回结构化结果，不抛异常。
 */
function validateDbConfig(env = process.env) {
  const errors = [];
  const warnings = [];
  const isProd = env.NODE_ENV === 'production';

  if (env.DB_USER !== undefined && (env.DB_USER === null || String(env.DB_USER).trim() === '')) {
    errors.push('DB_USER 不能为空字符串');
  }

  if (isProd) {
    const explicitDb = firstNonEmpty(env.DB_NAME, env.DB_DATABASE, env.POSTGRES_DB);
    if (!explicitDb) {
      errors.push('生产环境必须显式设置 DB_NAME（或 DB_DATABASE / POSTGRES_DB），禁止隐式回退到默认库名 safety_dashboard');
    }
    const password = env.DB_PASSWORD !== undefined ? env.DB_PASSWORD : env.PGPASSWORD;
    const hasPassword = password !== undefined && password !== null && String(password).length > 0;
    if (!hasPassword) {
      if (env.DB_ALLOW_TRUST_AUTH === 'true') {
        warnings.push('生产未设置 DB_PASSWORD，但 DB_ALLOW_TRUST_AUTH=true 显式允许 trust 认证（仅限本机 socket / 可信网络，须确认无远程密码绕过风险）');
      } else {
        errors.push('生产环境 DB_PASSWORD 不能为空（如确为本机 trust 认证须显式设置 DB_ALLOW_TRUST_AUTH=true）');
      }
    }
  }

  try {
    buildPgPoolConfig(env);
  } catch (err) {
    errors.push(`连接池参数非法: ${err.message}`);
  }

  return { ok: errors.length === 0, valid: errors.length === 0, errors, warnings };
}

module.exports = {
  buildPgPoolConfig,
  shouldAllowMemoryFallback,
  validateDbConfig,
};
