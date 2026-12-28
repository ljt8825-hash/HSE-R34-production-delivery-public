/**
 * HSE-R04 工作线 B：mobileV1 五业务域薄封装（patrol / hazard / activity / induction / home-profile）
 *
 * 边界声明：
 * - 全部经由 utils/request.ts 的 request()（T0A 认证状态机：401 单飞刷新 + 会话隔离）与
 *   api/client.ts 的 uploadMobileAttachment()（附件上传，复用同一状态机），零 wx.request 直调。
 * - 不重新实现 token 刷新；不修改既有 mobileV1.ts（认证/个人域）与 client.ts/request.ts。
 * - C-04 批量规则仍为候选：batchSubmit 仅透传 items，不写死上限（上限由服务端/业务裁决决定）。
 */
import { request } from '../utils/request'
import { uploadMobileAttachment } from './client'
import { ApiResult, buildApiResult } from '../utils/api'

export const V1_PREFIX = '/api/mobile/v1'

/** 统一响应处理：request() 的 ApiResponse → buildApiResult（HTTP 2xx 且 body.success !== false 才 ok） */
function wrap<T>(res: { status: number; data?: any }): ApiResult<T> {
  return buildApiResult<T>({ status: res.status, data: res.data })
}

// ---------- patrol（巡查） ----------
export function createInspection(input: {
  clientRequestId: string
  townshipCode: string
  inspectedAt: string
  content: string
  location?: { lat: number; lng: number; address?: string | null }
  attachmentSlots?: { slot: string; attachmentId: string }[]
  hazardIds?: string[]
}) {
  return request(`${V1_PREFIX}/inspections`, { method: 'POST', data: input }).then(wrap<any>)
}

export function listInspections(query: { page?: number; pageSize?: number; from?: string; to?: string } = {}) {
  return request(`${V1_PREFIX}/patrol/records`, { data: query }).then(wrap<any>)
}

// ---------- hazard（隐患） ----------
export function createHazard(input: {
  clientRequestId: string
  description: string
  hazardType?: string
  riskLevel?: string
  location?: string
  hazardDate?: string
  attachmentIds?: Array<string | number>
  townshipCode?: string
  comment?: string
}) {
  return request(`${V1_PREFIX}/hazard/report`, { method: 'POST', data: input }).then(wrap<any>)
}

export function listHazards(query: { status?: string; page?: number; pageSize?: number } = {}) {
  return request(`${V1_PREFIX}/hazard/list`, { data: query }).then(wrap<any>)
}

/** 本人相关隐患（我上报 / 我负责整改 / 我经办），非特权角色只读范围 */
export function listMyHazards(query: { status?: string; page?: number; pageSize?: number } = {}) {
  return request(`${V1_PREFIX}/hazard/self-list`, { data: query }).then(wrap<any>)
}

export function getHazard(hazardId: string) {
  return request(`${V1_PREFIX}/hazard/${encodeURIComponent(hazardId)}`).then(wrap<any>)
}

export function getMyHazard(hazardId: string) {
  return request(`${V1_PREFIX}/hazard/self/${encodeURIComponent(hazardId)}`).then(wrap<any>)
}

export function assignHazard(hazardId: string, input: { assigneeEmployeeId: number; comment?: string; deadlineDays?: number; deadlineDate?: string }) {
  return request(`${V1_PREFIX}/hazard/${encodeURIComponent(hazardId)}/assign`, { method: 'POST', data: input }).then(wrap<any>)
}

export function rectifyHazard(hazardId: string, input: { rectification: string; comment?: string; attachmentIds?: Array<string | number> }) {
  return request(`${V1_PREFIX}/hazard/${encodeURIComponent(hazardId)}/rectify`, { method: 'POST', data: input }).then(wrap<any>)
}

export function reviewHazard(hazardId: string, input: { decision: 'approved' | 'rejected'; comment?: string; expectedVersion?: number }) {
  return request(`${V1_PREFIX}/hazard/${encodeURIComponent(hazardId)}/review`, { method: 'POST', data: input }).then(wrap<any>)
}

/** 兼容旧调用名：按真实后端四段动作路由分发 */
export function transitionHazard(hazardId: string, target: string, comment?: string) {
  if (target === 'assign' || target === 'rectify' || target === 'review') {
    const map: Record<string, string> = { assign: 'assign', rectify: 'rectify', review: 'review' }
    return request(`${V1_PREFIX}/hazard/${encodeURIComponent(hazardId)}/${map[target]}`, { method: 'POST', data: { comment } }).then(wrap<any>)
  }
  return Promise.resolve({ ok: false, status: 400, body: { success: false, message: '不支持的流转动作: ' + target }, message: '不支持的流转动作', data: undefined } as ApiResult<any>)
}

// ---------- activity（培训/周例会/三检） ----------
export type ActivityKind = 'daily_training' | 'monthly_training' | 'weekly_meeting' | 'sancha'

export function listActivities(query: { kind?: ActivityKind; from?: string; to?: string; page?: number; pageSize?: number } = {}) {
  return request(`${V1_PREFIX}/training/activities`, { data: query }).then(wrap<any>)
}

export function submitActivity(input: { kind: ActivityKind; clientRequestId: string; occurredAt: string; content: string; participantUserIds?: string[]; attachmentSlots?: { slot: string; attachmentId: string }[] }) {
  return request(`${V1_PREFIX}/activities`, { method: 'POST', data: input }).then(wrap<any>)
}

/** C-04 候选：批量提交仅透传 items 数组；全有或全无语义由服务端事务保证，前端不写死上限 */
export function batchSubmitActivities(input: { kind: ActivityKind; clientRequestId: string; items: Array<{ itemClientRequestId: string; occurredAt: string; content: string; participantUserIds?: string[]; attachmentSlots?: { slot: string; attachmentId: string }[] }> }) {
  return request(`${V1_PREFIX}/activities/batch`, { method: 'POST', data: input }).then(wrap<any>)
}

export function reviewActivity(activityRecordId: string, decision: 'approved' | 'rejected', comment?: string) {
  return request(`${V1_PREFIX}/activities/${activityRecordId}/review`, {
    method: 'POST',
    data: { decision, comment },
  }).then(wrap<any>)
}

// ---------- induction（入职/三级教育） ----------
export function listInductions(query: { userId?: string; townshipCode?: string; page?: number; pageSize?: number } = {}) {
  return request(`${V1_PREFIX}/inductions`, { data: query }).then(wrap<any>)
}

export function getMyEducationStatus() {
  return request(`${V1_PREFIX}/edu/status`).then(wrap<any>)
}

// ---------- home / profile（首页聚合与个人中心） ----------
export function getHomeAggregate(date?: string) {
  return request(`${V1_PREFIX}/summary`, { data: date ? { date } : {} }).then(wrap<any>)
}

export function getProfile() {
  return request(`${V1_PREFIX}/me`).then(wrap<any>)
}

// ---------- 附件（复用 client.ts 上传，零绕行） ----------
export { uploadMobileAttachment as uploadV1Attachment }
