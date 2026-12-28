/**
 * HSE-R04-P06 WP-D：小程序剩余只读接口页面切换层（仓库副本，D 盘原件不动）
 *
 * 覆盖端点（全部只读 GET，经 v1PageAdapter / mobileV1ThreeViolations → utils/request.ts T0A 401 状态机）：
 * - GET /api/mobile/v1/three-violations（列表：page/pageSize/reviewStatus/from/to/townshipCode）
 * - GET /api/mobile/v1/three-violations/:id（详情：永不回退旧接口，防止 404/403 跨通道绕过归属校验）
 * - GET /api/mobile/v1/inductions（入职审批只读，服务端强制 SELF，仅传 page/pageSize）
 * - GET /api/mobile/v1/edu/status（三级教育整体快照，服务端强制 SELF）
 *
 * 回退与开关（与 P04 策略一致）：
 * - 总开关复用 p04PageSwitch.P04_V1_ENABLED（=false 单点关闭全部 v1 调用，列表/入职/教育直接走 legacy）。
 * - 仅 v1 明确返回 HTTP 404 / 501 时对列表类请求受控回退 legacy，并标注 channel='v1_failed_fallback_legacy'。
 * - 401、403、400、409、5xx（含 500/503）与网络异常/超时（status=0）一律不回退 legacy。
 * - 详情接口不做任何 legacy 回退：legacy 无对应详情路由，且 r04 记录 ID 与旧台账编号不同源，
 *   404 若回退可能误读旧库同号记录、403 若回退则直接绕过 v1 归属/乡镇 scope。
 * - 注：PAGE_API_MAPPING 中 /api/mobile/violation/list、/api/mobile/inductions、/api/mobile/edu/status
 *   为登记的 legacy 逻辑键（当前 Express/worker 未挂载同名旧路由）；回退若发生且 legacy 非 2xx，如实返回失败，绝不伪造成功。
 */
import { request } from '../utils/request'
import { ApiResult, buildNetworkErrorResult } from '../utils/api'
import { P04_V1_ENABLED } from './p04PageSwitch'
import type { Channel } from './p04PageSwitch'
import { adaptLegacyCall } from './v1PageAdapter'
import { getThreeViolationById } from './mobileV1ThreeViolations'

export type P06Channel = Channel

export interface SwitchResponse<T = any> {
  status: number
  data?: T
}

export interface SwitchOutcome<T = any> {
  res: SwitchResponse<T>
  channel: P06Channel
}

export interface ThreeViolationsPageQuery {
  page?: number
  pageSize?: number
  reviewStatus?: string
  from?: string
  to?: string
  townshipCode?: string
}

const TV_REVIEW_STATUS_WHITELIST = ['pending', 'approved', 'rejected']
const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}$/

function defaultStatusMessage(status: number): string {
  switch (status) {
    case 0:
      return '网络异常，请检查网络后重试'
    case 400:
      return '请求参数有误（400）'
    case 401:
      return '登录态已失效，请重新登录'
    case 403:
      return '当前账号无权限访问该数据（403）'
    case 404:
      return '未找到对应记录或接口（404）'
    case 409:
      return '数据状态冲突，请刷新后重试（409）'
    case 501:
      return '接口暂未就绪（501）'
    default:
      return '请求失败（HTTP ' + status + '）'
  }
}

function normalizeThreeViolationsQuery(query: ThreeViolationsPageQuery) {
  const page = Math.max(1, Math.floor(Number(query.page) || 1))
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(query.pageSize) || 20)))
  const reviewStatus = TV_REVIEW_STATUS_WHITELIST.indexOf(String(query.reviewStatus || '')) >= 0 ? String(query.reviewStatus) : ''
  const from = ISO_DATE_PREFIX_RE.test(String(query.from || '')) ? String(query.from) : ''
  const to = ISO_DATE_PREFIX_RE.test(String(query.to || '')) ? String(query.to) : ''
  const townshipCode = String(query.townshipCode || '').trim()
  return { page, pageSize, reviewStatus, from, to, townshipCode }
}

function apiResultToRaw(r: any): { status: number; data?: any } {
  const status = Number(r && r.status) || 0
  const body = r && r.body !== undefined ? r.body : r
  if (body && typeof body === 'object') {
    return { status, data: body }
  }
  return { status, data: { ok: false, success: false, message: (r && r.message) || '' } }
}

function failOutcome<T>(status: number, rawBody: any, fallbackMessage: string, channel: P06Channel): SwitchOutcome<T> {
  const bodyObj = rawBody && typeof rawBody === 'object' ? rawBody : {}
  const message = String(bodyObj.message || fallbackMessage || defaultStatusMessage(status))
  return {
    res: {
      status,
      data: {
        ...bodyObj,
        ok: false,
        success: false,
        message,
        _channel: channel,
      },
    },
    channel,
  }
}

function networkFailOutcome<T>(e: any, channel: P06Channel): SwitchOutcome<T> {
  const nr = buildNetworkErrorResult(e)
  return failOutcome<T>(0, nr.body, nr.message, channel)
}

async function callLegacyGet(legacyPath: string, data?: Record<string, any>): Promise<{ status: number; data?: any }> {
  try {
    return await request(legacyPath, { method: 'GET', data })
  } catch (e) {
    const nr = buildNetworkErrorResult(e)
    return { status: 0, data: nr.body }
  }
}

function extractRows(body: any): any[] {
  if (!body || typeof body !== 'object') return []
  if (Array.isArray(body.rows)) return body.rows
  if (Array.isArray(body.records)) return body.records
  if (body.data && typeof body.data === 'object' && Array.isArray(body.data.rows)) return body.data.rows
  return []
}

function isSuccessBody(body: any): boolean {
  return !!(body && typeof body === 'object' && body.ok !== false && body.success !== false)
}

function computeHasMore(dto: any, rows: any[], page: number, pageSize: number): boolean {
  const total = dto && dto.total !== undefined && dto.total !== null ? Number(dto.total) : NaN
  if (isFinite(total)) return page * pageSize < total
  return rows.length >= pageSize
}

function normalizeListSuccess(body: any, page: number, pageSize: number, channel: P06Channel): SwitchOutcome<any> {
  const dto = body && body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : body
  const rows = extractRows(body)
  const outPage = Number(dto && dto.page) || page
  const outPageSize = Number(dto && dto.pageSize) || pageSize
  const rawTotal = dto && dto.total !== undefined && dto.total !== null ? Number(dto.total) : NaN
  return {
    res: {
      status: 200,
      data: {
        success: true,
        rows,
        total: isFinite(rawTotal) ? rawTotal : rows.length,
        page: outPage,
        pageSize: outPageSize,
        hasMore: computeHasMore(dto, rows, outPage, outPageSize),
        _channel: channel,
      },
    },
    channel,
  }
}

/** 三违台账列表（v1 优先；仅 404/501 受控回退 legacy；401/403/400/409/5xx/网络异常绝不回退） */
export async function loadThreeViolationsPage(query: ThreeViolationsPageQuery = {}): Promise<SwitchOutcome<any>> {
  const q = normalizeThreeViolationsQuery(query)
  const v1Query: Record<string, string | number> = { page: q.page, pageSize: q.pageSize }
  if (q.reviewStatus) v1Query.reviewStatus = q.reviewStatus
  if (q.from) v1Query.from = q.from
  if (q.to) v1Query.to = q.to
  if (q.townshipCode) v1Query.townshipCode = q.townshipCode

  if (!P04_V1_ENABLED) {
    return loadLegacyThreeViolations(q, 'legacy')
  }

  let raw: { status: number; data?: any }
  try {
    const r: ApiResult<any> = await adaptLegacyCall('/api/mobile/violation/list', v1Query)
    raw = apiResultToRaw(r)
  } catch (e) {
    return networkFailOutcome(e, 'v1')
  }

  if (raw.status === 404 || raw.status === 501) {
    return loadLegacyThreeViolations(q, 'v1_failed_fallback_legacy')
  }
  if (raw.status >= 200 && raw.status < 300 && isSuccessBody(raw.data)) {
    return normalizeListSuccess(raw.data, q.page, q.pageSize, 'v1')
  }
  return failOutcome(raw.status, raw.data, defaultStatusMessage(raw.status), 'v1')
}

async function loadLegacyThreeViolations(
  q: { page: number; pageSize: number; reviewStatus: string; from: string; to: string; townshipCode: string },
  channel: P06Channel,
): Promise<SwitchOutcome<any>> {
  const legacyParams: Record<string, string | number> = { page: q.page, pageSize: q.pageSize }
  if (q.reviewStatus) legacyParams.reviewStatus = q.reviewStatus
  if (q.from) legacyParams.from = q.from
  if (q.to) legacyParams.to = q.to
  if (q.townshipCode) legacyParams.townshipCode = q.townshipCode
  const raw = await callLegacyGet('/api/mobile/violation/list', legacyParams)
  if (raw.status >= 200 && raw.status < 300 && isSuccessBody(raw.data)) {
    return normalizeListSuccess(raw.data, q.page, q.pageSize, channel)
  }
  return failOutcome(raw.status, raw.data, defaultStatusMessage(raw.status), channel)
}

/** 三违详情（GET /three-violations/:id）：任何状态码/网络错误均不回退旧接口 */
export async function loadThreeViolationDetailPage(recordId: string | number): Promise<SwitchOutcome<any>> {
  const idStr = String(recordId === undefined || recordId === null ? '' : recordId).trim()
  if (!/^\d+$/.test(idStr)) {
    return failOutcome(400, { errorCode: 'INVALID_RECORD_ID', message: '无效的三违记录编号' }, '无效的三违记录编号', 'v1')
  }
  if (!P04_V1_ENABLED) {
    return failOutcome(
      501,
      { errorCode: 'V1_DETAIL_DISABLED', message: 'v1 总开关已关闭；三违详情无兼容旧接口，未发起任何网络请求' },
      'v1 详情已停用',
      'v1',
    )
  }
  let raw: { status: number; data?: any }
  try {
    const r: ApiResult<any> = await getThreeViolationById(idStr)
    raw = apiResultToRaw(r)
  } catch (e) {
    return networkFailOutcome(e, 'v1')
  }
  if (raw.status >= 200 && raw.status < 300 && isSuccessBody(raw.data) && raw.data && raw.data.data) {
    return {
      res: { status: 200, data: { success: true, detail: raw.data.data, _channel: 'v1' } },
      channel: 'v1',
    }
  }
  return failOutcome(raw.status, raw.data, defaultStatusMessage(raw.status), 'v1')
}

/** 本人入职审批记录（服务端强制 employeeId=actor.employeeId；仅传 page/pageSize） */
export async function loadMyInductionsPage(query: { page?: number; pageSize?: number } = {}): Promise<SwitchOutcome<any>> {
  const page = Math.max(1, Math.floor(Number(query.page) || 1))
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(query.pageSize) || 10)))
  if (!P04_V1_ENABLED) {
    return loadLegacyInductions(page, pageSize, 'legacy')
  }
  let raw: { status: number; data?: any }
  try {
    const r: ApiResult<any> = await adaptLegacyCall('/api/mobile/inductions', { page, pageSize })
    raw = apiResultToRaw(r)
  } catch (e) {
    return networkFailOutcome(e, 'v1')
  }
  if (raw.status === 404 || raw.status === 501) {
    return loadLegacyInductions(page, pageSize, 'v1_failed_fallback_legacy')
  }
  if (raw.status >= 200 && raw.status < 300 && isSuccessBody(raw.data)) {
    return normalizeListSuccess(raw.data, page, pageSize, 'v1')
  }
  return failOutcome(raw.status, raw.data, defaultStatusMessage(raw.status), 'v1')
}

async function loadLegacyInductions(page: number, pageSize: number, channel: P06Channel): Promise<SwitchOutcome<any>> {
  const raw = await callLegacyGet('/api/mobile/inductions', { page, pageSize })
  if (raw.status >= 200 && raw.status < 300 && isSuccessBody(raw.data)) {
    return normalizeListSuccess(raw.data, page, pageSize, channel)
  }
  return failOutcome(raw.status, raw.data, defaultStatusMessage(raw.status), channel)
}

/** 本人三级教育快照状态（GET /edu/status；服务端强制 SELF，无查询参数） */
export async function loadMyEducationStatusPage(): Promise<SwitchOutcome<any>> {
  if (!P04_V1_ENABLED) {
    return loadLegacyEducationStatus('legacy')
  }
  let raw: { status: number; data?: any }
  try {
    const r: ApiResult<any> = await adaptLegacyCall('/api/mobile/edu/status')
    raw = apiResultToRaw(r)
  } catch (e) {
    return networkFailOutcome(e, 'v1')
  }
  if (raw.status === 404 || raw.status === 501) {
    return loadLegacyEducationStatus('v1_failed_fallback_legacy')
  }
  if (raw.status >= 200 && raw.status < 300 && isSuccessBody(raw.data)) {
    const edu = raw.data && raw.data.data !== undefined && raw.data.data !== null ? raw.data.data : raw.data
    return {
      res: { status: 200, data: { success: true, edu, _channel: 'v1' } },
      channel: 'v1',
    }
  }
  return failOutcome(raw.status, raw.data, defaultStatusMessage(raw.status), 'v1')
}

async function loadLegacyEducationStatus(channel: P06Channel): Promise<SwitchOutcome<any>> {
  const raw = await callLegacyGet('/api/mobile/edu/status')
  if (raw.status >= 200 && raw.status < 300 && isSuccessBody(raw.data)) {
    const edu = raw.data && raw.data.data !== undefined && raw.data.data !== null ? raw.data.data : raw.data
    return {
      res: { status: 200, data: { success: true, edu, _channel: channel } },
      channel,
    }
  }
  return failOutcome(raw.status, raw.data, defaultStatusMessage(raw.status), channel)
}
