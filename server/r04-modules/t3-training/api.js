/**
 * HSE-R04-P02 WP-D：T3 培训/周例会/三检查询与审核接口准备（api.js）
 *
 * 边界：
 * - 复用既有 activityService.createActivityWithOutbox（POST /api/mobile/v1/activities 正式路由不动，避免重复路由）。
 * - 查询对接真实表 public.training_activity_records（001 迁移已建，具备 PG 执行条件）。
 * - kind 映射：T3 模块 sancha ↔ DB driver_three_check（001 CHECK 约束实测）；weekly_meeting 独立保留。
 * - 审核写操作：C-03 审核权限未批准 → BLOCKED；批量提交：C-04 上限未裁决 → BLOCKED。
 */
'use strict'

const t3 = require('./module')

class T3ApiError extends Error {
  constructor(code, httpStatus, message) { super(message || code); this.code = code; this.httpStatus = httpStatus }
}

/** T3 业务 kind ↔ DB activity_kind 映射（001 迁移 CHECK 实测；weekly_meeting 两端同名独立保留） */
const KIND_TO_DB = { daily_training: 'daily_training', monthly_training: 'monthly_training', weekly_meeting: 'weekly_meeting', sancha: 'driver_three_check' }
const DB_TO_KIND = Object.fromEntries(Object.entries(KIND_TO_DB).map(([k, v]) => [v, k]))

function mapKindToDb(kind) {
  if (!KIND_TO_DB[kind]) throw new T3ApiError('UNKNOWN_KIND:' + kind, 400)
  return KIND_TO_DB[kind]
}

/** 查询构建：T3 buildActivityQuery 校验 → kind 映射为 DB 值（kindDb 由 repository 层替换进第一个占位参数） */
function buildActivityListQuery(query = {}) {
  // P05 WP-E 缺陷修复：kind 不得同时进入模块层 whereSql（业务值 sancha）与 kindDb（DB 值
  // driver_three_check）——原先产生 activity_kind=$1 AND activity_kind=$2 参数错位，kind 过滤恒空。
  // kind 统一经 kindDb 单通道注入（下方原逻辑保持）。
  const { kind, ...rest } = query
  const q = t3.buildActivityQuery(rest) // 校验+分页归一（INVALID_QUERY 400）
  return {
    whereSql: q.whereSql,
    params: q.params,
    kindDb: kind ? mapKindToDb(kind) : null,
    limit: q.limit, offset: q.offset, page: q.page, pageSize: q.pageSize,
  }
}

/** 活动列表查询（只读，真实表）；行内 kind 反向映射回业务 kind */
async function listActivities(repository, query) {
  const q = buildActivityListQuery(query)
  const rows = await repository.listActivities(q)
  return rows.map((r) => ({ ...r, kind: DB_TO_KIND[r.activity_kind] || r.activity_kind }))
}

/** 审核写操作：C-03 BLOCKED（无条件拒绝，不默认放行） */
function reviewActivityGate() {
  throw new T3ApiError('RULE_PENDING_C03', 403, '活动审核权限矩阵未批准（C-03），审核操作 BLOCKED')
}

/** 批量提交：C-04 BLOCKED（上限与全有或全无的持久化未批准前不开路由） */
function batchSubmitGate() {
  throw new T3ApiError('RULE_PENDING_C04', 403, '批量提交上限与保留期未裁决（C-04），批量路由 BLOCKED')
}

module.exports = { T3ApiError, KIND_TO_DB, DB_TO_KIND, mapKindToDb, buildActivityListQuery, listActivities, reviewActivityGate, batchSubmitGate }
