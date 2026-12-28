const { Pool } = require('pg');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { buildPgPoolConfig, shouldAllowMemoryFallback, validateDbConfig } = require('./dbPoolOptions');
const fsSyncStderr = (s) => require('fs').writeSync(2, s);

// R05 WP-C 集成接线：统一超时/keepAlive/池参数；生产环境显式校验 DB_NAME 与密码（fail-fast）
if (process.env.NODE_ENV === 'production') {
  const check = validateDbConfig(process.env);
  if (!check.ok) {
    fsSyncStderr('[DB] 生产数据库配置非法（fail-fast）: ' + check.errors.join('; ') + '\n');
    process.exit(1);
  }
}
const poolEnv = { ...process.env };
if (!poolEnv.DB_NAME && !poolEnv.DB_DATABASE && !poolEnv.POSTGRES_DB && !poolEnv.PGDATABASE && process.env.NODE_ENV !== 'production') {
  poolEnv.DB_NAME = 'safety_dashboard';
}
const pgConfig = {
  ...buildPgPoolConfig(poolEnv),
  max: parseInt(process.env.DB_POOL_MAX) || 30, // 事故模块并发查询需要；DB_POOL_MAX 可调，默认保留 30
};

const pool = new Pool(pgConfig);

var dbConnected = false;

pool.on('error', (err) => {
  console.warn('[DB] PostgreSQL 连接池异常:', err.message);
  dbConnected = false;
  if (shouldAllowMemoryFallback(process.env)) {
    console.warn(
      '\n' +
      '!'.repeat(72) + '\n' +
      '[DB][严重] 连接池异常，已切换为「内存降级模式」。\n' +
      '           此后所有读接口将静默返回空数据（HTTP 200 + 空数组），\n' +
      '           前端会显示「暂无数据」而不是报错 —— 请勿误判为业务数据为空！\n' +
      '           修复：确认 PostgreSQL 可用后重启后端。\n' +
      '!'.repeat(72) + '\n'
    );
  }
});

const testConnection = async () => {
  try {
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    dbConnected = true;
    console.log('[DB] PostgreSQL 连接池初始化成功');
  } catch (err) {
    dbConnected = false;
    if (!shouldAllowMemoryFallback(process.env)) {
      console.error('[DB] PostgreSQL 连接失败且内存降级已禁用（fail-closed）！受影响 API 将返回错误。请检查数据库配置:', err.message);
    } else {
      console.warn(
        '\n' +
        '!'.repeat(72) + '\n' +
        '[DB][严重] PostgreSQL 连接失败，开发环境已进入「内存降级模式」。\n' +
        '           原因: ' + err.message + '\n' +
        '           影响: isConnected() 返回 false，全部读接口静默返回空数据\n' +
        '                 （HTTP 200 + 空数组/零值），前端显示「暂无数据」而非报错。\n' +
        '                 【请勿把「空数据」误判为业务上没有数据！】\n' +
        '           范围: 仅开发环境。生产环境 isConnected() 恒为 true，\n' +
        '                 DB 故障会正常抛出错误，不受此降级影响。\n' +
        '           修复: 确认 PostgreSQL 可用后重启后端。\n' +
        '!'.repeat(72) + '\n'
      );
    }
  }
};

/**
 * 是否走数据库路径。
 * HSE-R11-WP-B：非测试环境即使连接池断开也返回 true，强制所有业务走真实 SQL，
 * 由 PostgreSQL 错误触发 503（errorHandler 统一映射），绝不进入各服务的进程内内存假成功分支。
 * 仅 NODE_ENV=test 保留真实连接态，以兼容既有 Jest 单元测试夹具（不用于任何真实运行环境）。
 * 真实健康状态请使用 isDbHealthy()。
 */
const isConnected = () => {
  if (dbConnected) return true;
  if (process.env.NODE_ENV === 'test') return false;
  return true;
};

/** 供健康检查/运维使用的真实连接池状态，不影响业务数据路径。 */
const isDbHealthy = () => dbConnected;

module.exports = {
  pool,
  testConnection,
  isConnected,
  isDbHealthy,
  shouldAllowMemoryFallback
};
