/**
 * HSE-R05 WP-D：小程序业务闭环写接口封装（统一底座 Express /api/mobile/v1/*）。
 *
 * 铁律：
 * - 仅走统一底座 v1 写路径（POST /patrol/records、POST /activities、PUT /me/profile），附件走 POST /attachments；
 *   绝不回退旧 Worker 写接口（/api/mobile/patrol/submit、/api/mobile/training/submit 等），绝不伪造成功。
 * - 幂等键 clientRequestId 由调用方草稿持有并持久化：超时/断网/5xx/403 写门禁失败均不清草稿、不换键；
 *   仅在服务端确认 2xx 成功或用户显式「重新发起新记录」时才轮换。
 * - 403 写门禁（WRITE_ENDPOINT_BLOCKED / 功能开关关闭）不触发登出、不触发 Token 刷新；401 沿用 T0A 状态机。
 */
import { API_BASE } from '../utils/config'
import { getSession, patchSession } from '../utils/session'
import {
  resolveUnauthorizedAction,
  canRetryInSameSession,
  clearInvalidSessionIfStillCurrent,
} from '../utils/request'
import { mobileApiPost, uploadMobileAttachment } from './client'

export const R05_V1_WRITE_ENABLED = true
export const R05_V1_PATROL_WRITE_ENABLED = R05_V1_WRITE_ENABLED
export const R05_V1_TRAINING_WRITE_ENABLED = R05_V1_WRITE_ENABLED

const PROFILE_PUT_PATH = '/api/mobile/v1/me/profile'
const PROFILE_PUT_TIMEOUT = 15000

export type R05ErrorKind =
  | 'feature_disabled'
  | 'forbidden'
  | 'conflict'
  | 'network'
  | 'unauthorized'
  | 'validation'
  | 'not_found'
  | 'server'
  | 'business'

export interface R05ErrorInfo {
  kind: R05ErrorKind
  userMessage: string
  isFeatureDisabled: boolean
  isConflict: boolean
  isIdempotencyConflict: boolean
  isNetwork: boolean
}

function readErrorCode(body: any): string {
  if (!body || typeof body !== 'object') return ''
  if (typeof body.errorCode === 'string' && body.errorCode) return body.errorCode
  if (typeof body.code === 'string' && body.code) return body.code
  return ''
}

export function classifyR05Error(status: number, body?: any): R05ErrorInfo {
  const code = readErrorCode(body).toUpperCase()
  const reason = body && typeof body.reason === 'string' ? body.reason.toUpperCase() : ''
  const serverMsg = body && typeof body.message === 'string' ? body.message.trim() : ''

  if (status === 0) {
    const timeout = code === 'MP_REQUEST_TIMEOUT'
    return {
      kind: 'network',
      userMessage: (timeout ? '请求超时' : '网络异常') + '，草稿已保留，请重试（将沿用同一提交标识，不会重复建单）',
      isFeatureDisabled: false,
      isConflict: false,
      isIdempotencyConflict: false,
      isNetwork: true,
    }
  }
  if (status === 401) {
    return {
      kind: 'unauthorized',
      userMessage: '登录态已失效，请重新登录后再试（本地草稿已保留）',
      isFeatureDisabled: false,
      isConflict: false,
      isIdempotencyConflict: false,
      isNetwork: false,
    }
  }
  if (status === 403) {
    const featureDisabled =
      code === 'WRITE_ENDPOINT_BLOCKED' ||
      code === 'WRITE_FEATURE_DISABLED' ||
      code === 'FEATURE_DISABLED' ||
      code === 'WRITE_NOT_OPEN' ||
      code === 'ROUTE_NOT_IN_PERMISSION_MATRIX' ||
      reason === 'WRITE_FEATURE_DISABLED' ||
      /写接口业务规则未获批准|写方法未开放|写操作尚未开放|写接口尚未开放|功能开关.*关闭|未在权限覆盖表登记/.test(serverMsg)
    if (featureDisabled) {
      return {
        kind: 'feature_disabled',
        userMessage: '该写操作尚未开放（业务规则未批准/功能开关关闭），草稿已保留，未写入旧通道',
        isFeatureDisabled: true,
        isConflict: false,
        isIdempotencyConflict: false,
        isNetwork: false,
      }
    }
    return {
      kind: 'forbidden',
      userMessage: serverMsg ? serverMsg + '（403，无权限，草稿已保留）' : '当前账号无权限执行该操作（403），草稿已保留',
      isFeatureDisabled: false,
      isConflict: false,
      isIdempotencyConflict: false,
      isNetwork: false,
    }
  }
  if (status === 409) {
    const idemConflict =
      code === 'IDEMPOTENCY_CONFLICT' ||
      code === 'CLIENT_REQUEST_ID_CONFLICT' ||
      code === 'IDEMPOTENCY_KEY_CONFLICT' ||
      /幂等键|提交标识|clientRequestId/i.test(serverMsg)
    return {
      kind: 'conflict',
      userMessage: idemConflict
        ? '提交标识冲突：同一提交标识已对应不同内容。请勿直接覆盖原记录，可确认后点击「重新发起新记录」。'
        : serverMsg || '数据状态已变化（409），请核对最新状态后重试',
      isFeatureDisabled: false,
      isConflict: true,
      isIdempotencyConflict: idemConflict,
      isNetwork: false,
    }
  }
  if (status === 404) {
    return {
      kind: 'not_found',
      userMessage: serverMsg || '接口暂未上线或目标记录不存在（404）',
      isFeatureDisabled: false,
      isConflict: false,
      isIdempotencyConflict: false,
      isNetwork: false,
    }
  }
  if (status === 400 || status === 422) {
    return {
      kind: 'validation',
      userMessage: serverMsg ? serverMsg + '（请修改后重试）' : '提交内容未通过服务端校验（HTTP ' + status + '）',
      isFeatureDisabled: false,
      isConflict: false,
      isIdempotencyConflict: false,
      isNetwork: false,
    }
  }
  if (status >= 500) {
    return {
      kind: 'server',
      userMessage: '服务端暂时异常（HTTP ' + status + '），草稿已保留，请稍后重试',
      isFeatureDisabled: false,
      isConflict: false,
      isIdempotencyConflict: false,
      isNetwork: false,
    }
  }
  return {
    kind: 'business',
    userMessage: serverMsg || '提交失败（HTTP ' + status + '），草稿已保留',
    isFeatureDisabled: false,
    isConflict: false,
    isIdempotencyConflict: false,
    isNetwork: false,
  }
}

export interface R05WriteResult {
  ok: boolean
  status: number
  id?: string
  recordNo?: string
  batchNo?: string
  deduplicated: boolean
  idempotentReplay: boolean
  errorCode?: string
  message: string
  classified: R05ErrorInfo
  data?: any
}

function toWriteResult(res: { ok: boolean; status: number; body?: any; message?: string; data?: any }): R05WriteResult {
  const body = res.body && typeof res.body === 'object' ? res.body : {}
  const data = res.data !== undefined && res.data !== null ? res.data : (body.data !== undefined ? body.data : {})
  const d = data && typeof data === 'object' ? data : {}
  const id = d.id !== undefined && d.id !== null ? String(d.id) : (d.recordId ? String(d.recordId) : '')
  const dedup = !!(d.deduplicated || d.idempotent || d.idempotentReplay || body.deduplicated || body.idempotent)
  const replay = !!(d.idempotentReplay || body.idempotentReplay)
  const classified = res.ok
    ? classifyR05Error(res.status || 200, body)
    : classifyR05Error(res.status || 0, body)
  return {
    ok: res.ok,
    status: res.status,
    id: id || undefined,
    recordNo: d.recordNo ? String(d.recordNo) : undefined,
    batchNo: d.batchNo ? String(d.batchNo) : (body.batchNo ? String(body.batchNo) : undefined),
    deduplicated: dedup,
    idempotentReplay: replay,
    errorCode: readErrorCode(body) || undefined,
    message: res.ok
      ? (replay || dedup ? '该记录已提交过（幂等去重）' : (res.message || body.message || '提交成功'))
      : classified.userMessage,
    classified,
    data,
  }
}

export interface PatrolV1SubmitInput {
  clientRequestId: string
  inspectedAt: string
  /** R07 WP-C：可选；仅当客户端确有显式乡镇编码时携带，空值/占位符不发送，由服务端权威映射裁决 */
  townshipCode?: string
  content: string
  attachmentIds?: string[]
}

/** POST /api/mobile/v1/patrol/records（绝不回退旧写接口） */
export function submitPatrolV1(input: PatrolV1SubmitInput): Promise<R05WriteResult> {
  if (!R05_V1_PATROL_WRITE_ENABLED) {
    return Promise.resolve({
      ok: false,
      status: 403,
      deduplicated: false,
      idempotentReplay: false,
      errorCode: 'WRITE_ENDPOINT_BLOCKED',
      message: '该写操作尚未开放（客户端开关关闭）',
      classified: classifyR05Error(403, { errorCode: 'WRITE_ENDPOINT_BLOCKED' }),
    })
  }
  const body: Record<string, any> = {
    clientRequestId: String(input.clientRequestId || '').trim(),
    inspectedAt: input.inspectedAt || new Date().toISOString(),
    content: String(input.content || ''),
  }
  const townshipCode = String(input.townshipCode || '').trim().slice(0, 64)
  if (townshipCode && townshipCode !== '未指定乡镇') body.townshipCode = townshipCode
  if (Array.isArray(input.attachmentIds) && input.attachmentIds.length > 0) {
    body.attachmentIds = input.attachmentIds.map(String)
  }
  return mobileApiPost<any>('/api/mobile/v1/patrol/records', body, {
    idempotencyKey: body.clientRequestId,
    timeout: 20000,
  }).then(toWriteResult, (err) => toWriteResult({ ok: false, status: 0, body: {}, message: String((err && err.message) || err) }))
}

export interface TrainingActivityV1SubmitInput {
  clientRequestId: string
  activityKind: string
  month: string
  stateCode: 'uploaded' | 'not_held'
  noReason?: string
  trainDate?: string
  weekStart?: string
  weekEnd?: string
  trainingCategory?: string
  remark?: string
  attachments?: { sign?: string[]; scene?: string[] }
  attachmentIds?: string[]
}

/** POST /api/mobile/v1/activities（真实 PG activityService，不发送伪造提交人字段） */
export function submitTrainingActivityV1(input: TrainingActivityV1SubmitInput): Promise<R05WriteResult> {
  if (!R05_V1_TRAINING_WRITE_ENABLED) {
    return Promise.resolve({
      ok: false,
      status: 403,
      deduplicated: false,
      idempotentReplay: false,
      errorCode: 'WRITE_ENDPOINT_BLOCKED',
      message: '该写操作尚未开放（客户端开关关闭）',
      classified: classifyR05Error(403, { errorCode: 'WRITE_ENDPOINT_BLOCKED' }),
    })
  }
  const body: Record<string, any> = {
    activityKind: input.activityKind,
    month: input.month,
    stateCode: input.stateCode,
    clientRequestId: String(input.clientRequestId || '').trim(),
  }
  if (input.stateCode === 'not_held') body.noReason = String(input.noReason || '').trim().slice(0, 100)
  if (input.trainDate && /^\d{4}-\d{2}-\d{2}$/.test(input.trainDate)) body.trainDate = input.trainDate
  if (input.weekStart && input.weekEnd) {
    body.weekStart = input.weekStart
    body.weekEnd = input.weekEnd
  }
  if (input.trainingCategory) body.trainingCategory = input.trainingCategory.slice(0, 32)
  if (input.remark) body.remark = input.remark.slice(0, 200)
  if (input.attachments && typeof input.attachments === 'object') {
    const slots: Record<string, string[]> = {}
    if (input.attachments.sign && input.attachments.sign.length) slots.sign = input.attachments.sign.map(String)
    if (input.attachments.scene && input.attachments.scene.length) slots.scene = input.attachments.scene.map(String)
    if (Object.keys(slots).length > 0) body.attachments = slots
  } else if (Array.isArray(input.attachmentIds) && input.attachmentIds.length > 0) {
    body.attachmentIds = input.attachmentIds.map(String)
  }
  return mobileApiPost<any>('/api/mobile/v1/activities', body, {
    idempotencyKey: body.clientRequestId,
    timeout: 20000,
  }).then(toWriteResult, (err) => toWriteResult({ ok: false, status: 0, body: {}, message: String((err && err.message) || err) }))
}

export interface AttachmentUploadBatchResult {
  ok: boolean
  attachmentIds: string[]
  uploadedMap: { path: string; attachmentId: string }[]
  failedMessage?: string
  classified?: R05ErrorInfo
}

/**
 * 把本地照片逐张上传到 v1 私有附件暂存区（/api/mobile/v1/attachments），收集真实 attachmentId。
 * 任一失败立即中止并返回 ok:false（绝不把部分上传伪装成全部成功，也不携带旧飞书 file_token 冒充 v1 附件）。
 */
export async function uploadAttachmentIdsV1(
  filePaths: string[],
  slot?: string,
  onProgress?: (done: number, total: number) => void,
  alreadyUploaded?: { path: string; attachmentId: string }[],
): Promise<AttachmentUploadBatchResult> {
  const paths = (filePaths || []).map((p) => String(p || '').trim()).filter(Boolean)
  const cache = new Map<string, string>()
  ;(alreadyUploaded || []).forEach((item) => {
    if (item && item.path && item.attachmentId) cache.set(item.path, item.attachmentId)
  })
  if (!paths.length) {
    return { ok: true, attachmentIds: [], uploadedMap: Array.from(cache.entries()).map(([path, attachmentId]) => ({ path, attachmentId })) }
  }
  const ids: string[] = []
  const seen = new Set<string>()
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i]
    let id = cache.get(p) || ''
    if (!id) {
      const r = await uploadMobileAttachment(p, slot)
      const data: any = r.data || (r.body && (r.body as any).data) || {}
      id = String((data && (data.attachmentId || data.id)) || '') || ''
      if (!r.ok || !id) {
        const classified = classifyR05Error(r.status, r.body)
        return {
          ok: false,
          attachmentIds: ids,
          uploadedMap: Array.from(cache.entries()).map(([k, v]) => ({ path: k, attachmentId: v })),
          failedMessage: '第 ' + (i + 1) + '/' + paths.length + ' 张照片上传失败：' + classified.userMessage,
          classified,
        }
      }
      cache.set(p, id)
    }
    if (!seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
    if (typeof onProgress === 'function') onProgress(i + 1, paths.length)
  }
  return {
    ok: true,
    attachmentIds: ids,
    uploadedMap: Array.from(cache.entries()).map(([k, v]) => ({ path: k, attachmentId: v })),
  }
}

export interface ProfilePutResult {
  ok: boolean
  status: number
  phone?: string
  message: string
  classified: R05ErrorInfo
}

function profilePutOnce(phone: string, token: string | null): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    wx.request({
      url: API_BASE + PROFILE_PUT_PATH,
      method: 'PUT',
      data: { phone },
      header: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      timeout: PROFILE_PUT_TIMEOUT,
      success: (res) => {
        const body: any = res.data && typeof res.data === 'object' ? res.data : {}
        resolve({ status: res.statusCode, body })
      },
      fail: (err) => reject(err),
    })
  })
}

/**
 * 更新本人联系方式（PUT /api/mobile/v1/me/profile）。
 * - 请求体只携带联系方式 phone，绝不携带 employeeId / role / department / username；
 * - 复用 T0A 401 决策状态机（单飞刷新 + 最多重试 1 次 + 会话隔离清会话）；
 * - 404 / 403 / 网络异常一律如实返回 ok:false，由页面提示且不破坏现有个人中心只读展示。
 */
export async function updateMyContactProfile(phoneRaw: string): Promise<ProfilePutResult> {
  const phone = String(phoneRaw || '').trim()
  if (!/^1\d{10}$/.test(phone)) {
    return {
      ok: false,
      status: 400,
      message: '请输入正确的 11 位手机号',
      classified: classifyR05Error(400, { message: '请输入正确的 11 位手机号' }),
    }
  }
  const session = getSession()
  const tokenAtStart: string | null = session ? session.token : null
  const sessionIdAtStart: string | null = session ? session.sessionId : null
  const handle = (status: number, body: any): ProfilePutResult => {
    if (status >= 200 && status < 300 && body && body.success !== false) {
      const latest = getSession()
      const data = body.data && typeof body.data === 'object' ? body.data : {}
      const savedPhone = String(data.phone || phone)
      if (latest && (!sessionIdAtStart || latest.sessionId === sessionIdAtStart)) {
        patchSession({ employee: { ...latest.employee, phone: savedPhone } })
      }
      return {
        ok: true,
        status,
        phone: savedPhone,
        message: '联系方式已更新',
        classified: classifyR05Error(status, body),
      }
    }
    const classified = classifyR05Error(status, body)
    const message =
      status === 404
        ? '资料修改接口暂未上线（404），资料未修改'
        : classified.userMessage
    return { ok: false, status, message, classified }
  }

  try {
    const first = await profilePutOnce(phone, tokenAtStart)
    if (first.status !== 401 || !tokenAtStart || !sessionIdAtStart) {
      return handle(first.status, first.body)
    }
    const action = await resolveUnauthorizedAction(tokenAtStart, sessionIdAtStart)
    if (action.kind !== 'retry') {
      return handle(first.status, first.body)
    }
    if (!canRetryInSameSession(sessionIdAtStart, action.retryToken)) {
      return handle(first.status, first.body)
    }
    const retried = await profilePutOnce(phone, action.retryToken)
    if (retried.status === 401) {
      clearInvalidSessionIfStillCurrent(sessionIdAtStart, action.retryToken)
    }
    return handle(retried.status, retried.body)
  } catch (e) {
    const anyErr = e as any
    const isTimeout = !!(anyErr && anyErr.isTimeout) || /timeout|超时/i.test(String((anyErr && anyErr.errMsg) || (anyErr && anyErr.message) || e || ''))
    return {
      ok: false,
      status: 0,
      message: isTimeout ? '修改超时，请检查网络后重试（资料未修改）' : '网络异常，请检查网络后重试（资料未修改）',
      classified: classifyR05Error(0, { errorCode: isTimeout ? 'MP_REQUEST_TIMEOUT' : 'MP_NETWORK_ERROR' }),
    }
  }
}
