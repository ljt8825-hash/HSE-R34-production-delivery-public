'use strict';

/**
 * 本机隔离 Worker 运行测试专用字段映射解析器。
 * 仅用于本地测试表映射验证，不代表生产飞书字段映射。
 */
async function resolveOutboxFields(target, row) {
  const searchField = (target && target.searchField) || '幂等键';
  const searchValue =
    target && target.searchValue !== undefined && target.searchValue !== null
      ? target.searchValue
      : String((row && row.aggregate_id) || '');
  if (!searchValue) {
    return { ok: false, code: 'MISSING_FIELD_VALUE', message: '本地测试 searchValue 为空', retryable: false };
  }
  return { ok: true, fields: { [searchField]: String(searchValue) } };
}

module.exports = { resolveOutboxFields };
