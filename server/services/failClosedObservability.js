/**
 * fail-closed 可观测性最小支撑（HSE-R05-CODE-REVIEW-FIX06 WP-C）
 *
 * 原则：
 * - 仅输出白名单内的固定枚举/布尔/小整数与严格正则校验后的 sqlState/requestId/source。
 * - 绝不输出异常对象、err.message、err.stack、SQL 文本、查询参数、表名原文、员工 ID、乡镇文本或凭据。
 * - 按 (component, operation, errorCode, outcome) 固定枚举键做 60s 内存窗口限频（无定时器，避免句柄挂起），
 *   key 不含员工 ID / requestId / source 等高基数值，防止内存膨胀。
 * - 所有日志调用均 try/catch 包裹；logger 异常绝不改变业务 fail-closed 返回值或抛出异常。
 */
'use strict';

const WINDOW_MS = 60 * 1000;
const MAX_BUCKETS = 256;
const buckets = new Map();

const COMPONENTS = new Set(['org_mapping', 'crosswalk', 'township_scope', 'repository_http']);
const OUTCOMES = new Set([
  'not_configured',
  'query_failed',
  'no_approved_active_row',
  'multiple_active_rows_conflict',
  'invalid_result_row',
  'input_invalid',
  'degraded_to_self',
]);
const FAILURE_CATEGORIES = new Set(['infrastructure', 'data_mapping', 'data_conflict', 'unknown']);
const SQLSTATE_RE = /^[0-9A-Z]{5}$/;
const OPERATION_RE = /^[a-z][a-z0-9_]{1,63}$/;
const ERROR_CODE_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const SOURCE_RE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/i;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ERRNO_WHITELIST = new Set(['ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'EHOSTUNREACH', 'ENOTFOUND', 'EPIPE']);
const INFRA_SQLSTATE_PREFIXES = ['08', '42', '53', '57', '58'];

const ALLOWED_META_KEYS = new Set([
  'component',
  'operation',
  'errorCode',
  'outcome',
  'failureCategory',
  'sqlState',
  'tableConfigured',
  'rowCountObserved',
  'source',
  'requestId',
  'dedupWindowSec',
  'dedupSuppressed',
]);

/**
 * 仅从可信 cause 链的 code 字段提取 SQLSTATE / 白名单 errno（正则白名单校验）。
 * 绝不读取/解析 err.message 或 SQL 文本；有界深度 8 跳并防循环引用，找不到明确返回 UNKNOWN。
 */
function extractSqlState(err) {
  const visited = new Set();
  let cur = err;
  for (let depth = 0; cur && typeof cur === 'object' && depth < 8 && !visited.has(cur); depth++) {
    visited.add(cur);
    const code = typeof cur.code === 'string' ? cur.code : '';
    if (SQLSTATE_RE.test(code) || ERRNO_WHITELIST.has(code)) return code;
    const next = cur.cause;
    cur = next && typeof next === 'object' ? next : null;
  }
  return 'UNKNOWN';
}

function classifyFailureCategory(err) {
  const sqlState = extractSqlState(err);
  if (ERRNO_WHITELIST.has(sqlState)) return 'infrastructure';
  if (INFRA_SQLSTATE_PREFIXES.some((p) => sqlState.startsWith(p))) return 'infrastructure';
  return 'unknown';
}

function sanitizeSqlState(raw) {
  if (typeof raw !== 'string') return null;
  if (SQLSTATE_RE.test(raw) || ERRNO_WHITELIST.has(raw)) return raw;
  return 'UNKNOWN';
}

function resolveTargetLogger(explicitLogger) {
  if (explicitLogger && typeof explicitLogger === 'object') {
    if (typeof explicitLogger.warn === 'function' || typeof explicitLogger.error === 'function') {
      return explicitLogger;
    }
  }
  try {
    // 惰性加载 winston logger：避免纯单元测试仅 require 模块就打开日志文件句柄
    return require('../utils/logger');
  } catch (_) {
    return console;
  }
}

function emitFailClosedLog(params) {
  try {
    const p = params || {};
    const component = COMPONENTS.has(p.component) ? p.component : null;
    const outcome = OUTCOMES.has(p.outcome) ? p.outcome : null;
    const failureCategory = FAILURE_CATEGORIES.has(p.failureCategory) ? p.failureCategory : 'unknown';
    const operation = typeof p.operation === 'string' && OPERATION_RE.test(p.operation) ? p.operation : null;
    const errorCode = typeof p.errorCode === 'string' && ERROR_CODE_RE.test(p.errorCode) ? p.errorCode : null;
    if (!component || !outcome || !operation || !errorCode) return false;

    const level = p.level === 'error' ? 'error' : 'warn';
    const key = `${component}|${operation}|${errorCode}|${outcome}`;
    const now = typeof p.nowMs === 'number' && Number.isFinite(p.nowMs) ? p.nowMs : Date.now();
    const existing = buckets.get(key);
    if (existing && now >= existing.windowStart && now - existing.windowStart < WINDOW_MS) {
      existing.suppressed += 1;
      return false;
    }

    const meta = {
      component,
      operation,
      errorCode,
      outcome,
      failureCategory,
      dedupWindowSec: Math.floor(WINDOW_MS / 1000),
      dedupSuppressed: existing ? existing.suppressed : 0,
    };

    let sqlState = p.sqlState !== undefined ? sanitizeSqlState(p.sqlState) : (p.err ? extractSqlState(p.err) : null);
    if (sqlState !== null) meta.sqlState = sqlState;
    if (typeof p.tableConfigured === 'boolean') meta.tableConfigured = p.tableConfigured;
    if (p.rowCountObserved === 0 || p.rowCountObserved === 2) meta.rowCountObserved = p.rowCountObserved;
    if (typeof p.source === 'string' && SOURCE_RE.test(p.source)) meta.source = p.source;
    if (typeof p.requestId === 'string' && REQUEST_ID_RE.test(p.requestId)) meta.requestId = p.requestId;

    buckets.set(key, { windowStart: now, suppressed: 0 });
    if (buckets.size > MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      buckets.delete(oldestKey);
    }

    const log = resolveTargetLogger(p.logger);
    const msg = `[fail-closed] ${component} ${operation} ${outcome} (${errorCode})`;
    const fn = level === 'error'
      ? (log && typeof log.error === 'function' ? log.error : log && log.warn)
      : (log && typeof log.warn === 'function' ? log.warn : log && log.error);
    if (typeof fn !== 'function') return false;
    fn.call(log, msg, meta);
    return true;
  } catch (_) {
    return false;
  }
}

function _resetRateLimitForTests() {
  buckets.clear();
}

module.exports = {
  ALLOWED_META_KEYS,
  emitFailClosedLog,
  extractSqlState,
  classifyFailureCategory,
  _resetRateLimitForTests,
};
