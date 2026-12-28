/**
 * Repository / 数据库错误对外 HTTP 响应脱敏最小策略（HSE-R05-CODE-REVIEW-FIX07 WP-B）
 *
 * 原则：
 * - 只负责 message 是否可对外展示与内部日志脱敏，不计算/改变 HTTP status、errorCode 或 JSON 结构。
 * - toRepositoryError 产生的 7 个数据库包装码、原生 SQLSTATE/errno 错误、以及任意 5xx 错误一律使用固定安全文案。
 * - 明确业务校验/业务规则/权限拒绝（4xx 且非数据库包装码）保留原有业务 message。
 * - 内部日志仅走 failClosedObservability 白名单字段（不输出 e.message / err 对象 / SQL / 表名）。
 */
'use strict';

const failClosedObs = require('../../services/failClosedObservability');
const { PG_WRAPPED_ERROR_CODES } = require('./pgRepositoryBase');

const SQLSTATE_RE = /^[0-9A-Z]{5}$/;
const ERRNO_WHITELIST = new Set(['ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'EHOSTUNREACH', 'ENOTFOUND', 'EPIPE']);
const PG_CODE_SET = new Set(PG_WRAPPED_ERROR_CODES);

const SAFE_DB_MESSAGE_MAP = Object.freeze({
  STORAGE_NOT_PROVISIONED: '数据表未就绪（STORAGE_NOT_PROVISIONED）',
  CONNECTION_FAILED: '数据服务连接暂不可用，请稍后重试',
  ECONNREFUSED: '数据服务连接暂不可用，请稍后重试',
  ETIMEDOUT: '数据服务连接暂不可用，请稍后重试',
  DUPLICATE_KEY: '数据已存在或违反唯一约束，请核对后重试',
  FK_VIOLATION: '存在关联数据约束，无法执行该操作',
  SERIALIZATION_FAILURE: '并发冲突，请稍后重试',
  DEADLOCK_DETECTED: '并发冲突，请稍后重试',
  DB_ERROR: '服务内部处理失败，请稍后重试',
});
const DEFAULT_SAFE_INTERNAL_MESSAGE = '服务内部处理失败，请稍后重试';

function shouldMaskRepoMessage(e) {
  if (!e || typeof e !== 'object') return true;
  if (PG_CODE_SET.has(e.code)) return true;
  const c = typeof e.code === 'string' ? e.code : '';
  if (SQLSTATE_RE.test(c) || ERRNO_WHITELIST.has(c)) return true;
  const hs = typeof e.httpStatus === 'number' ? e.httpStatus : NaN;
  if (Number.isFinite(hs) && hs >= 500 && hs < 600) return true;
  return false;
}

function safeMessageFor(e) {
  if (e && typeof e.code === 'string' && Object.prototype.hasOwnProperty.call(SAFE_DB_MESSAGE_MAP, e.code)) {
    return SAFE_DB_MESSAGE_MAP[e.code];
  }
  return DEFAULT_SAFE_INTERNAL_MESSAGE;
}

function logInternalRepoError(e, opts = {}) {
  const fc = failClosedObs.classifyFailureCategory(e);
  failClosedObs.emitFailClosedLog({
    component: 'repository_http',
    operation: opts.operation || 'send_repo_error',
    errorCode: opts.errorCode || 'REPOSITORY_INTERNAL_ERROR',
    outcome: 'query_failed',
    failureCategory: fc,
    sqlState: failClosedObs.extractSqlState(e),
    level: 'error',
    source: opts.source || 'http:repository_route',
  });
}

module.exports = {
  shouldMaskRepoMessage,
  safeMessageFor,
  logInternalRepoError,
};
