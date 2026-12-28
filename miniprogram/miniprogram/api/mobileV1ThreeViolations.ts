/**
 * HSE-R04-P02 WP-G：三违业务域封装（补齐 B 线五域缺口——D 盘 vio 页面所需）
 *
 * 边界：
 * - 经 utils/request.ts（T0A 401 状态机）与 api/client.ts 附件通道，零 wx.request 直调。
 * - C-03 未批准：后端无三违审核路由，submit 可达（等 T1 038 表 + Repository 就绪后挂载），
 *   review 接口前端封装存在但后端 BLOCKED——页面须按 RULE_PENDING_C03 呈现不可用。
 */
import { request } from '../utils/request'
import { buildApiResult, ApiResult } from '../utils/api'

export const V1_PREFIX = '/api/mobile/v1'

function wrap<T>(res: { status: number; data?: any }): ApiResult<T> {
  return buildApiResult<T>({ status: res.status, data: res.data })
}

/** 三违类型（与 T1 validateThreeViolationInput 主体契约一致：driver/vehicle/internal 至少一个） */
export type ThreeViolationSubject =
  | { subjectType: 'driver'; driverCode: string }
  | { subjectType: 'vehicle'; vehicleCode: string }
  | { subjectType: 'internal'; violatorCode: string }

export function submitThreeViolation(input: {
  clientRequestId: string
  townshipCode: string
  occurredAt: string
  subject: ThreeViolationSubject
  description: string
  attachmentSlots?: { slot: string; attachmentId: string }[]
}) {
  return request(`${V1_PREFIX}/three-violations`, { method: 'POST', data: input }).then(wrap<any>)
}

/** 列表查询参数对齐 t1-patrol/api.js buildThreeViolationListQuery 白名单（reviewStatus/from/to/townshipCode/page/pageSize） */
export interface ThreeViolationListQuery {
  page?: number
  pageSize?: number
  from?: string
  to?: string
  reviewStatus?: string
  townshipCode?: string
}

export function listThreeViolations(query: ThreeViolationListQuery = {}) {
  const data: Record<string, string | number> = {}
  if (query.page !== undefined && query.page !== null) data.page = query.page
  if (query.pageSize !== undefined && query.pageSize !== null) data.pageSize = query.pageSize
  if (query.from) data.from = query.from
  if (query.to) data.to = query.to
  if (query.reviewStatus) data.reviewStatus = query.reviewStatus
  if (query.townshipCode) data.townshipCode = query.townshipCode
  return request(`${V1_PREFIX}/three-violations`, { method: 'GET', data }).then(wrap<any>)
}

/** 三违单条详情（只读；GET /three-violations/:id 已挂载，404/403 由页面如实呈现，不回退旧接口） */
export function getThreeViolationById(recordId: string | number) {
  return request(`${V1_PREFIX}/three-violations/${encodeURIComponent(String(recordId))}`, { method: 'GET' }).then(wrap<any>)
}

/** 审核入口：后端 C-03 BLOCKED（403 RULE_PENDING_C03），封装保留契约位，页面不得本地推断权限 */
export function reviewThreeViolation(recordId: string, decision: 'approved' | 'rejected', comment?: string) {
  return request(`${V1_PREFIX}/three-violations/${recordId}/review`, {
    method: 'POST',
    data: { decision, comment },
  }).then(wrap<any>)
}
