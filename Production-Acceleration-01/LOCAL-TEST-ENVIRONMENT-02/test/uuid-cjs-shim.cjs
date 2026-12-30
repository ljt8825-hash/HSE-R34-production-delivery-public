'use strict';

/**
 * Jest 测试运行时 UUID v4 兼容垫片（HSE-LOCAL-TEST-ENVIRONMENT-02）。
 *
 * 背景：server/package.json 的 uuid@14 为 ESM-only 包；Node.js 22 生产/脚本运行时
 * 可通过 require(esm) 加载，但 Jest 30 的 CommonJS VM 运行器无法直接 require ESM，
 * 导致所有间接 require('../app') 的历史套件在加载阶段即 \"Unexpected token 'export'\"。
 *
 * 本垫片仅在 Jest 测试运行时经 jest.integration.config.js moduleNameMapper 映射，
 * 不修改生产依赖、不修改业务源码；只实现业务实际使用的 v4()，以 Node 内建
 * crypto.randomUUID() 生成标准 RFC 4122 v4 UUID。
 */
const crypto = require('crypto');

const NIL = '00000000-0000-0000-0000-000000000000';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validate(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

function version(value) {
  return validate(value) ? parseInt(value.charAt(14), 16) : undefined;
}

module.exports = {
  v4: () => crypto.randomUUID(),
  validate,
  version,
  NIL,
};
