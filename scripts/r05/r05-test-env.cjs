'use strict';
/**
 * R05 隔离测试环境初始化（仓库内可复用版本，替代个人机器 Temp 绝对路径引用）。
 * 必须在 require 任何 server/ 模块之前调用 setupIsolatedEnv()。
 * 安全约束：仅允许 test_ 前缀数据库；默认连接 127.0.0.1:5432 本地隔离实例，绝不读取 .env。
 */
function setupIsolatedEnv(dbName, extra = {}) {
  if (typeof dbName !== 'string' || !dbName.startsWith('test_')) {
    throw new Error('Refusing non-test database name: ' + dbName);
  }
  const env = {
    NODE_ENV: 'test',
    DB_HOST: '127.0.0.1',
    DB_PORT: '5432',
    DB_USER: 'postgres',
    DB_PASSWORD: 'test-only',
    DB_NAME: dbName,
    JWT_SECRET: 'TEST_ONLY_r05-isolated-test-jwt-secret-0123456789abcdef-strong',
    JWT_REFRESH_SECRET: 'TEST_ONLY_r05-isolated-test-refresh-secret-0123456789abcdef',
    HSE_ENFORCE_HTTPS: 'false',
    ...extra,
  };
  for (const [k, v] of Object.entries(env)) {
    if (v === null || v === undefined) delete process.env[k];
    else process.env[k] = String(v);
  }
  delete process.env.DATABASE_URL;
  process.env.DB_DATABASE = dbName;
  process.env.SERVE_DIST = '0';
  return process.env;
}

module.exports = { setupIsolatedEnv };
