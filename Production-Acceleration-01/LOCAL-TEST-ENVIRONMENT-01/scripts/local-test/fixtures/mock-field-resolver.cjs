'use strict';
// 本机隔离测试专用字段映射桩：仅映射受控幂等键字段，不依赖生产 schema。
module.exports = {
  resolveOutboxFields: async (target, row, ctx) => {
    const sf = (ctx && ctx.searchField) || target.searchField || '幂等键';
    const sv = target.searchValue !== undefined && target.searchValue !== null ? target.searchValue : (ctx && ctx.searchValue);
    return { ok: true, fields: { [sf]: sv } };
  },
};
