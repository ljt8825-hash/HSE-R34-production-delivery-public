/**
 * R03 真实测试 PG Jest 配置（仅收集 __tests__/r03-pg/*.test.js）。
 * 执行前须显式：
 *   ALLOW_INTEGRATION_TESTS=true NODE_ENV=test DB_NAME=test_hse_r03_impl_01 R03_TEST_PG_DBNAME=test_hse_r03_impl_01
 */
'use strict';

module.exports = {
  testEnvironment: 'node',
  globalSetup: '<rootDir>/scripts/jest-integration-gate-setup.cjs',
  setupFiles: ['<rootDir>/test/r03PgSetup.js'],
  testMatch: ['**/__tests__/r03-pg/*.test.js'],
  testTimeout: 60000,
  maxWorkers: 1,
  verbose: true,
};
