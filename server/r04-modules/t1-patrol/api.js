/**
 * HSE-R04-P02 WP-B：T1 巡查/三违真实接口准备（api.js）
 *
 * 边界：
 * - 复用 T0A 认证状态机、middleware/response 封装、syncOutboxService 事务边界（注入）。
 * - Repository 注入（WP-A pgRepositoryBase 契约：queryOne/withTx fail-closed）。
 * - 写操作规则门禁：C-03（审核权限）/C-06（附件槽位）/C-07（主表+关联边）未批准 → 受控 BLOCKED。
 * - 查询接口可运行（repository fail-closed 时返回 503 STORAGE_NOT_PROVISIONED，不伪造空列表）。
 */
'use strict'

const { RULE_GATES } = require('./gates')
const { RepositoryError } = require('../repository/pgRepositoryBase')

class T1ApiError extends Error {
  constructor(code, httpStatus, message) { super(message || code); this.code = code; this.httpStatus = httpStatus }
}

/** GET 查询参数校验与构建（供 repository 层拼 SQL） */
function buildInspectionListQuery(query = {}) {
  const errors = []
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20))
  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/
  if (query.from !== undefined && !ISO_DATE_RE.test(String(query.from))) errors.push('BAD_FROM')
  if (query.to !== undefined && !ISO_DATE_RE.test(String(query.to))) errors.push('BAD_TO')
  if (query.townshipCode != null && typeof query.townshipCode !== 'string') errors.push('BAD_TOWNSHIP')
  if (errors.length) throw new T1ApiError('INVALID_QUERY', 400, errors.join(';'))
  const where = []
  const params = []
  if (query.townshipCode) { where.push('township_code = $' + (params.length + 1)); params.push(query.townshipCode) }
  // P05 WP-A：SELF 限定（非特权角色仅本人巡查记录；townshipScope 服务裁决后注入）
  if (query.selfEmployeeId) { where.push('inspector_employee_id = $' + (params.length + 1)); params.push(Number(query.selfEmployeeId)) }
  if (query.from) { where.push('inspected_at >= $' + (params.length + 1)); params.push(query.from) }
  if (query.to) { where.push('inspected_at <= $' + (params.length + 1)); params.push(query.to) }
  return { whereSql: where.length ? 'WHERE ' + where.join(' AND ') : '', params, limit: pageSize, offset: (page - 1) * pageSize, page, pageSize }
}

/** 查询巡查列表：repository 注入；fail-closed（表不存在→503 受控，不返回伪造空列表） */
async function listInspections(repository, query) {
  const q = buildInspectionListQuery(query)
  return repository.list(q) // repository 内部走 queryOne → 42P01 → RepositoryError(503)
}

/** 巡查创建（写）：事务边界由 repository.createInTx 承担（store+outbox 同事务）；规则门禁显式前置 */
async function createInspectionGate(repository, input, { permissionChecker = null, knownSlots = null } = {}) {
  // C-06：附件槽位白名单未批准 → 有附件时 BLOCKED
  if ((input.attachmentSlots || []).length > 0 && !knownSlots) {
    throw new T1ApiError(RULE_GATES.C06.code, 403, '附件槽位白名单未批准（C-06），带附件提交 BLOCKED')
  }
  // C-07：主表未建/关联边未裁决 → repository 层会 503；此处显式声明门禁来源
  return repository.createInTx(input, { knownSlots })
}

/** 三违审核（写）：C-03 BLOCKED——无条件拒绝，不得默认放行 */
function reviewThreeViolation() {
  throw new T1ApiError(RULE_GATES.C03.code, 403, '三违审核权限矩阵未批准（C-03），审核操作 BLOCKED')
}

/** P04 WP-B：三违列表查询参数构建（只读；reviewStatus 枚举白名单，其余 BLOCKED 项不进 SQL） */
function buildThreeViolationListQuery(query = {}) {
  const errors = []
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20))
  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/
  const STATUS_RE = /^(pending|approved|rejected)$/
  if (query.reviewStatus !== undefined && !STATUS_RE.test(String(query.reviewStatus))) errors.push('BAD_STATUS')
  if (query.from !== undefined && !ISO_DATE_RE.test(String(query.from))) errors.push('BAD_FROM')
  if (query.to !== undefined && !ISO_DATE_RE.test(String(query.to))) errors.push('BAD_TO')
  if (query.townshipCode != null && typeof query.townshipCode !== 'string') errors.push('BAD_TOWNSHIP')
  if (errors.length) throw new T1ApiError('INVALID_QUERY', 400, errors.join(';'))
  const where = []
  const params = []
  if (query.townshipCode) { where.push('v.township_code = $' + (params.length + 1)); params.push(query.townshipCode) }
  if (query.reviewStatus) { where.push('v.review_status = $' + (params.length + 1)); params.push(query.reviewStatus) }
  if (query.from) { where.push('v.occurred_at >= $' + (params.length + 1)); params.push(query.from) }
  if (query.to) { where.push('v.occurred_at <= $' + (params.length + 1)); params.push(query.to) }
  if (query.driverId) { where.push('v.driver_id = $' + (params.length + 1)); params.push(Number(query.driverId)) }
  if (query.violatorEmployeeId) { where.push('v.violator_employee_id = $' + (params.length + 1)); params.push(Number(query.violatorEmployeeId)) }
  return { whereSql: where.length ? 'WHERE ' + where.join(' AND ') : '', params, limit: pageSize, offset: (page - 1) * pageSize, page, pageSize }
}

/** 三违列表（只读；repository 注入；写路径仍 BLOCKED 不受影响） */
async function listThreeViolations(repository, query) {
  const q = buildThreeViolationListQuery(query)
  return repository.list(q)
}

module.exports = { T1ApiError, buildInspectionListQuery, listInspections, createInspectionGate, reviewThreeViolation, buildThreeViolationListQuery, listThreeViolations }
