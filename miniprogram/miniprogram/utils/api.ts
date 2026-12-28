/**
 * 业务响应薄封装：统一 HTTP 2xx 与响应包络判定，保留原始 body、业务错误码与 message。
 * 底层走 utils/request.ts（自动带 Session Token、单飞 401 刷新最多重试一次）。
 *
 * 路由边界（T0A 冻结）：
 * - apiGet/apiPost 为【既有未迁移页面的过渡封装】，兼容 FIX01/FIX02 E2 契约，T1～T5 新业务不得用于调用旧 Worker；
 * - T1～T5 统一业务请求公共入口为 api/client.ts（mobileApiGet / mobileApiPost / mobileApiRequest），仅放行 /api/mobile/v1/*。
 */
import { request } from './request'

export interface ApiResult<T> {
  ok: boolean
  status: number
  body: T
  message: string
  /** 受控适配层错误码（如 RULE_PENDING_C-03 / UNKNOWN_LEGACY_ENDPOINT） */
  errorCode?: string
  /** Express 响应包络中的 data 字段（仅当 body 显式含 data 字段时提取，否则为 undefined） */
  data?: any
}

const NETWORK_ERROR = '网络异常，请检查网络后重试'

/**
 * 统一响应包络归一化（供 apiGet/apiPost 与 api/client.ts 共用，保证全端同一口径）：
 * 1. HTTP 200～299 视为 HTTP 成功；body.success === false 仍判定业务失败；
 * 2. data 提取规则：body 为对象且显式含自有属性 data 时原样取 body.data（保留 null/0/[]），否则为 undefined；
 * 3. body 原样保留（含 errorCode、code、message 等错误详情）；非对象原始响应包为 { value: rawBody }；
 * 4. 返回对象固定为 { ok, status, body, message, data } 五个自有键。
 */
export function buildApiResult<T>(res: { status: number; data?: any }): ApiResult<T> {
  const rawBody = res && res.data !== undefined ? res.data : undefined
  const body: any =
    rawBody !== null && typeof rawBody === 'object'
      ? rawBody
      : rawBody !== undefined && rawBody !== null
        ? { value: rawBody }
        : {}
  const status = res ? res.status : 0
  const httpOk = status >= 200 && status < 300
  const ok = httpOk && body.success !== false
  const hasDataField = body !== null && typeof body === 'object' && Object.prototype.hasOwnProperty.call(body, 'data')
  const data = hasDataField ? body.data : undefined
  const message =
    body && typeof body.message === 'string' && body.message
      ? body.message
      : ok
        ? ''
        : '请求失败（HTTP ' + status + '）'
  return {
    ok,
    status,
    body: body as T,
    message,
    data,
  }
}

/** 网络异常/超时（未收到有效 HTTP 响应）统一结果：status=0，errorCode 同时放入 body 便于排查。 */
export function buildNetworkErrorResult<T>(e: any): ApiResult<T> {
  const isTimeout = !!(e && typeof e === 'object' && e.isTimeout) || /timeout|超时/i.test(String((e && (e.message || e.errMsg)) || ''))
  const message = isTimeout ? '请求超时，请检查网络后重试' : NETWORK_ERROR
  const errorCode = isTimeout ? 'MP_REQUEST_TIMEOUT' : 'MP_NETWORK_ERROR'
  return {
    ok: false,
    status: 0,
    body: { success: false, code: errorCode, errorCode, message } as T,
    message,
    data: undefined,
  }
}

/** 提取错误码：优先业务字符串 errorCode，其次 Express code（成功时为 0，失败常为 HTTP 状态码）。 */
export function getApiErrorCode(result: ApiResult<any>): string | number | undefined {
  const body: any = result && result.body
  if (!body || typeof body !== 'object') return undefined
  if (body.errorCode !== undefined && body.errorCode !== null && body.errorCode !== '') return body.errorCode
  return body.code
}

// R27 WP-C：小程序隐患页沿用旧 DTO，但请求统一转接到 PG 统一底座 /api/mobile/v1/hazard/*。
function hzParseQuery(qs: string): Record<string, string> {
  const out: Record<string, string> = {}
  String(qs || '').split('&').forEach((kv) => {
    if (!kv) return
    const i = kv.indexOf('=')
    const k = decodeURIComponent(i >= 0 ? kv.slice(0, i) : kv)
    const v = decodeURIComponent(i >= 0 ? kv.slice(i + 1) : '')
    if (k) out[k] = v
  })
  return out
}
function hzAttachmentIds(tokens: any): number[] | null {
  if (!Array.isArray(tokens) || tokens.length === 0) return []
  const ids: number[] = []
  for (const t of tokens) {
    const m = /^v1:(\d+)$/.exec(String(t || ''))
    if (!m) return null
    ids.push(Number(m[1]))
  }
  return ids
}
function hzPgStatus(st: any): string {
  if (st === 'closed') return '已闭环'
  if (st === 'pending_review') return '待验收'
  return '待整改'
}
function hzPgRowToLegacy(x: any): any {
  const row = x || {}
  const atts = Array.isArray(row.attachments) ? row.attachments : []
  return {
    recordId: String(row.id),
    hazardNo: row.hazardNo || ('PG-' + row.id),
    category: row.hazard_type || '未分类',
    level: row.risk_level || '一般隐患',
    description: row.description || '',
    location: row.location || '',
    findTime: String(row.hazard_date || row.created_at || '').slice(0, 10),
    status: hzPgStatus(row.status),
    rectifierId: row.responsible_id != null ? String(row.responsible_id) : '',
    rectifierName: row.responsible_name || '',
    rectifierDept: '',
    finderName: row.checker_name || '',
    rectifySubmittedAt: row.rectify_date ? String(row.rectify_date).slice(0, 10) : '',
    deadline: row.deadline_days ? ('剩余' + row.deadline_days + '天') : '',
    overdue: false,
    rejectCount: 0,
    reviewResult: row.review_result === 'pass' ? '通过' : (row.review_result === 'fail' ? '打回' : ''),
    photoTokens: atts.filter((a: any) => a.slot !== 'rectify').map((a: any) => 'v1:' + a.id),
    rectifyPhotoTokens: atts.filter((a: any) => a.slot === 'rectify').map((a: any) => 'v1:' + a.id),
    _source: 'pg',
  }
}
function hzSuccess(res: { status: number; data?: any }, extra: any): ApiResult<any> {
  const b: any = res.data && typeof res.data === 'object' ? res.data : {}
  return buildApiResult<any>({ status: res.status, data: Object.assign({ success: true, ok: true, _source: 'pg' }, extra, { data: b.data }) })
}
async function callHazardCompat<T>(method: 'GET' | 'POST', path: string, data?: any, timeout?: number): Promise<ApiResult<T>> {
  try {
    const qIdx = path.indexOf('?')
    const p = qIdx >= 0 ? path.slice(0, qIdx) : path
    const q = hzParseQuery(qIdx >= 0 ? path.slice(qIdx + 1) : '')
    const body = data || {}
    if (p === '/api/mobile/hazard/ai-fill') {
      return buildApiResult<T>({ status: 501, data: { success: false, errorCode: 'PG_AI_NOT_MIGRATED', message: '统一底座模式下 AI 识别暂未接入，请手工填写隐患信息' } })
    }
    if (p === '/api/mobile/hazard/submit' && method === 'POST') {
      const ids = hzAttachmentIds(body.photo_tokens)
      if (ids === null) return buildApiResult<T>({ status: 400, data: { success: false, message: '照片附件不是统一底座附件，请重新拍摄上传' } })
      const key = String(body.client_request_id || ('mp-hz-' + Date.now())).slice(0, 64)
      const payload: any = {
        hazardType: body.category || '其他',
        riskLevel: body.level || '一般',
        description: String(body.description || '').trim(),
        location: String(body.location || '').trim(),
        clientRequestId: key,
      }
      if (body.find_time) payload.hazardDate = String(body.find_time).slice(0, 10)
      if (ids.length) payload.attachmentIds = ids
      const res = await request<any>('/api/mobile/v1/hazard/report', { method: 'POST', data: payload, timeout })
      const b: any = res.data || {}
      if (res.status >= 200 && res.status < 300 && b && b.ok && b.data) {
        const d = b.data
        return buildApiResult<T>({ status: res.status, data: { success: true, ok: true, recordIds: [String(d.id != null ? d.id : '')], hazardNo: 'PG-' + (d.id != null ? d.id : ''), deduplicated: !!d.idempotent, data: d, _source: 'pg' } })
      }
      return buildApiResult<T>(res)
    }
    if (p === '/api/mobile/hazard/list' && method === 'GET') {
      const target = q.scope === 'all'
        ? '/api/mobile/v1/hazard/list?page=1&pageSize=100'
        : '/api/mobile/v1/hazard/self-list?page=1&pageSize=100'
      const res = await request<any>(target, { method: 'GET', timeout })
      const b: any = res.data || {}
      if (res.status >= 200 && res.status < 300 && b && b.ok) {
        const rows = (b.data && (b.data.rows || b.data.items)) || []
        return hzSuccess(res, { items: rows.map(hzPgRowToLegacy), total: (b.data && b.data.total) || rows.length })
      }
      return buildApiResult<T>(res)
    }
    if (p === '/api/mobile/hazard/detail' && method === 'GET') {
      const id = Number(q.id)
      if (!Number.isInteger(id) || id <= 0) return buildApiResult<T>({ status: 400, data: { success: false, message: '隐患 ID 非法' } })
      let res = await request<any>('/api/mobile/v1/hazard/' + id, { method: 'GET', timeout })
      if (res.status === 403) res = await request<any>('/api/mobile/v1/hazard/self/' + id, { method: 'GET', timeout })
      const b: any = res.data || {}
      if (res.status >= 200 && res.status < 300 && b && b.ok && b.data) return hzSuccess(res, { item: hzPgRowToLegacy(b.data) })
      return buildApiResult<T>(res)
    }
    if (p === '/api/mobile/hazard/todos' && method === 'GET') {
      let res = await request<any>('/api/mobile/v1/hazard/list?page=1&pageSize=100', { method: 'GET', timeout })
      if (res.status === 403) res = await request<any>('/api/mobile/v1/hazard/self-list?page=1&pageSize=100', { method: 'GET', timeout })
      const b: any = res.data || {}
      if (res.status >= 200 && res.status < 300 && b && b.ok) {
        const rows = (b.data && (b.data.rows || b.data.items)) || []
        return hzSuccess(res, { items: rows.map(hzPgRowToLegacy) })
      }
      return buildApiResult<T>(res)
    }
    if (p === '/api/mobile/hazard/assignable' && method === 'GET') {
      const qs = 'limit=100' + (q.q ? '&q=' + encodeURIComponent(q.q) : '')
      const res = await request<any>('/api/mobile/v1/hazard/assignable?' + qs, { method: 'GET', timeout })
      const b: any = res.data || {}
      if (res.status >= 200 && res.status < 300 && b && b.ok) return hzSuccess(res, { items: (b.data && b.data.items) || [] })
      return buildApiResult<T>(res)
    }
    if (p === '/api/mobile/hazard/assign' && method === 'POST') {
      const id = Number(body.record_id)
      const assignee = Number(body.assignee_id)
      if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(assignee) || assignee <= 0) return buildApiResult<T>({ status: 400, data: { success: false, message: '隐患或整改人参数非法' } })
      const payload: any = { assigneeEmployeeId: assignee, comment: '小程序指派整改' }
      if (body.deadline && /^\d{4}-\d{2}-\d{2}$/.test(String(body.deadline))) {
        const days = Math.max(1, Math.ceil((new Date(String(body.deadline) + 'T23:59:59').getTime() - Date.now()) / 86400000))
        payload.deadlineDays = Math.min(3650, days)
      }
      const res = await request<any>('/api/mobile/v1/hazard/' + id + '/assign', { method: 'POST', data: payload, timeout })
      const b: any = res.data || {}
      if (res.status >= 200 && res.status < 300 && b && b.ok) return hzSuccess(res, { notify: 'local' })
      return buildApiResult<T>(res)
    }
    if (p === '/api/mobile/hazard/rectify' && method === 'POST') {
      const id = Number(body.record_id)
      const ids = hzAttachmentIds(body.photo_tokens)
      if (!Number.isInteger(id) || id <= 0) return buildApiResult<T>({ status: 400, data: { success: false, message: '隐患 ID 非法' } })
      if (ids === null) return buildApiResult<T>({ status: 400, data: { success: false, message: '照片附件不是统一底座附件，请重新拍摄上传' } })
      const note = String(body.note || '').trim()
      const payload: any = { rectification: note || '已完成整改', comment: note || '小程序提交整改' }
      if (ids.length) payload.attachmentIds = ids
      const res = await request<any>('/api/mobile/v1/hazard/' + id + '/rectify', { method: 'POST', data: payload, timeout })
      const b: any = res.data || {}
      if (res.status >= 200 && res.status < 300 && b && b.ok) return hzSuccess(res, {})
      return buildApiResult<T>(res)
    }
    if (p === '/api/mobile/hazard/review' && method === 'POST') {
      const id = Number(body.record_id)
      const action = String(body.action || '')
      const comment = String(body.comment || '').trim()
      if (!Number.isInteger(id) || id <= 0) return buildApiResult<T>({ status: 400, data: { success: false, message: '隐患 ID 非法' } })
      if (action !== 'pass' && action !== 'reject') return buildApiResult<T>({ status: 400, data: { success: false, message: '验收动作非法' } })
      if (action === 'reject' && !comment) return buildApiResult<T>({ status: 400, data: { success: false, message: '打回必须填写原因' } })
      const payload = { decision: action === 'pass' ? 'approved' : 'rejected', comment: comment || '小程序验收通过' }
      const res = await request<any>('/api/mobile/v1/hazard/' + id + '/review', { method: 'POST', data: payload, timeout })
      const b: any = res.data || {}
      if (res.status >= 200 && res.status < 300 && b && b.ok) return hzSuccess(res, {})
      return buildApiResult<T>(res)
    }
    return buildApiResult<T>({ status: 404, data: { success: false, message: '未支持的隐患接口: ' + p } })
  } catch (e) {
    return buildNetworkErrorResult<T>(e)
  }
}

async function call<T>(method: 'GET' | 'POST', path: string, data?: any, timeout?: number): Promise<ApiResult<T>> {
  if (String(path || '').indexOf('/api/mobile/hazard/') === 0) {
    return callHazardCompat<T>(method, path, data, timeout)
  }
  try {
    const res = await request<T>(path, { method, data, timeout })
    return buildApiResult<T>(res)
  } catch (e) {
    return buildNetworkErrorResult<T>(e)
  }
}

/** 过渡期旧封装（仅供未迁移旧页面沿用既有路径）；T1～T5 新业务必须使用 api/client.ts。 */
export function apiGet<T = any>(path: string, timeout?: number): Promise<ApiResult<T>> {
  return call<T>('GET', path, undefined, timeout)
}

/** 过渡期旧封装（同 apiGet）；T1～T5 新业务必须使用 api/client.ts。 */
export function apiPost<T = any>(path: string, data?: any, timeout?: number): Promise<ApiResult<T>> {
  return call<T>('POST', path, data, timeout)
}

export function toastError(message: string): void {
  wx.showToast({ title: message || NETWORK_ERROR, icon: 'none', duration: 2600 })
}
