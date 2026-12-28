/**
 * HSE-R04 工作线 C：T1 巡查/三违 模块内部可运行代码
 * 边界：纯模块逻辑（校验/幂等/Outbox 事件/关联边对象），存储与 Outbox 皆注入；
 * 不冻结主表、不选 C-07 关联边方案、不实现 C-03 权限、零迁移 SQL。
 */
'use strict'

const T1_GATES = {
  C07_TABLE_FREEZE: 'BLOCKED',   // grid_inspection_records 主表冻结 BLOCKED
  C07_LINK_DESIGN: 'BLOCKED',    // 关联边方案（独立边表 vs 隐患侧外键）待 C-07 裁决
  C03_REVIEW_PERM: 'BLOCKED',    // 三违审核权限 BLOCKED
}

class ModuleError extends Error {
  constructor(code, httpStatus) {
    super(code)
    this.name = 'ModuleError'
    this.code = code
    this.httpStatus = httpStatus || 422
  }
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T/

/** 巡查输入校验；attachmentSlots 槽位白名单由业务配置注入（C-06 未批准前由调用方提供） */
function validateInspectionInput(input, knownSlots) {
  const errors = []
  if (!input) return { ok: false, errors: ['input required'] }
  if (typeof input.clientRequestId !== 'string' || !input.clientRequestId) errors.push('clientRequestId required')
  if (typeof input.townshipCode !== 'string' || !input.townshipCode) errors.push('townshipCode required')
  if (typeof input.inspectorUserId !== 'string' || !input.inspectorUserId) errors.push('inspectorUserId required')
  if (!ISO_RE.test(String(input.inspectedAt || ''))) errors.push('inspectedAt ISO8601 required')
  if (typeof input.content !== 'string' || input.content.length === 0 || input.content.length > 2000) errors.push('content 1..2000')
  for (const s of input.attachmentSlots || []) {
    if (!s || typeof s.slot !== 'string' || !s.attachmentId) errors.push('attachmentSlot malformed')
    else if (knownSlots && !knownSlots.includes(s.slot)) errors.push('UNKNOWN_SLOT:' + s.slot)
  }
  return { ok: errors.length === 0, errors }
}

/** 三违输入校验（driver/vehicle/内部人员至少一个主体） */
function validateThreeViolationInput(input, knownSlots) {
  const errors = []
  if (!input) return { ok: false, errors: ['input required'] }
  if (typeof input.clientRequestId !== 'string' || !input.clientRequestId) errors.push('clientRequestId required')
  if (typeof input.townshipCode !== 'string' || !input.townshipCode) errors.push('townshipCode required')
  if (!ISO_RE.test(String(input.occurredAt || ''))) errors.push('occurredAt ISO8601 required')
  if (!input.driverId && !input.vehicleId && !input.violatorUserId) errors.push('subject required (driver/vehicle/internal)')
  for (const s of input.evidenceSlots || []) {
    if (knownSlots && !knownSlots.includes(s.slot)) errors.push('UNKNOWN_SLOT:' + s.slot)
  }
  return { ok: errors.length === 0, errors }
}

/**
 * 创建巡查记录：幂等（同 clientRequestId 返回首次结果）；store/outboxSink 注入；
 * store.insert 与 outboxSink.append 在同一调用序列内执行，store 抛错时不入 Outbox（同事务边界模拟）。
 */
async function createInspection(store, outboxSink, input, config) {
  const v = validateInspectionInput(input, config && config.knownSlots)
  if (!v.ok) throw new ModuleError('INVALID_INPUT: ' + v.errors.join(';'), 400)
  const existing = await store.findByIdempotencyKey(input.clientRequestId)
  if (existing) return { ok: true, idempotent: true, record: existing }
  const record = {
    id: 'insp_' + input.clientRequestId,
    clientRequestId: input.clientRequestId,
    townshipCode: input.townshipCode,
    inspectorUserId: input.inspectorUserId,
    inspectedAt: input.inspectedAt,
    content: input.content,
    hazardIds: input.hazardIds || [],
    attachmentSlots: input.attachmentSlots || [],
    createdAt: new Date().toISOString(),
  }
  await store.insert(record) // 抛错 → 整体失败，不产 Outbox 事件
  await outboxSink.append({ type: 'patrol.record.created', payload: { recordId: record.id } })
  return { ok: true, idempotent: false, record }
}

/** 创建三违记录（同幂等/Outbox 边界；审核接口不实现——C-03 BLOCKED） */
async function createThreeViolation(store, outboxSink, input, config) {
  const v = validateThreeViolationInput(input, config && config.knownSlots)
  if (!v.ok) throw new ModuleError('INVALID_INPUT: ' + v.errors.join(';'), 400)
  const existing = await store.findByIdempotencyKey(input.clientRequestId)
  if (existing) return { ok: true, idempotent: true, record: existing }
  const record = {
    id: 'tv_' + input.clientRequestId,
    ...input,
    reviewStatus: 'pending',
    createdAt: new Date().toISOString(),
  }
  await store.insert(record)
  await outboxSink.append({ type: 'threeviolations.record.created', payload: { recordId: record.id } })
  return { ok: true, idempotent: false, record }
}

/** 巡查-隐患关联：仅构造关联对象与事件；边承载方式（边表/外键）待 C-07，不建第三张主表 */
async function linkHazard(store, outboxSink, { inspectionId, hazardId, userId }) {
  if (!inspectionId || !hazardId) throw new ModuleError('INVALID_LINK_ARGS', 400)
  const link = { inspectionId, hazardId, linkedAt: new Date().toISOString(), linkedBy: userId }
  await store.insertLink(link)
  await outboxSink.append({ type: 'hazard.linked.to.inspection', payload: { inspectionId, hazardId } })
  return { ok: true, link, edgeRepresentation: 'C07_RULE_PENDING' }
}

module.exports = { T1_GATES, ModuleError, validateInspectionInput, validateThreeViolationInput, createInspection, createThreeViolation, linkHazard }
