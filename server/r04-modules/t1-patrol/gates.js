/**
 * WP-B 规则门禁登记（T1 写接口前置门禁；与 T1_GATES 源码门禁同源）
 */
'use strict'

const RULE_GATES = {
  C03: { code: 'RULE_PENDING_C03', scope: '三违审核权限矩阵', approved: false },
  C06: { code: 'RULE_PENDING_C06', scope: '附件槽位必传与白名单', approved: false },
  C07: { code: 'RULE_PENDING_C07', scope: '巡查主表冻结与巡查-隐患关联边方案', approved: false },
}

module.exports = { RULE_GATES }
