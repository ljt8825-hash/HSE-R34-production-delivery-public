/**
 * T0A 统一小程序业务请求公共入口（仅 T0 维护；T1～T5 业务开发只能调用本模块或 api/mobileV1.ts 的类型化封装）。
 *
 * 安全红线：
 * - 仅放行 Express `/api/mobile/v1/*`；旧 Worker 路径（非 v1 的 `/api/mobile/*`）、绝对 URL、`..` 路径穿越一律本地拒绝，
 *   绝不发起 wx.request，绝不携带 Express JWT 到旧 Worker，也不会触发旧 Worker 401 刷新重试；
 * - 统一响应包络与 utils/api.ts buildApiResult 完全一致：HTTP 2xx 且 body.success !== false 才算 ok；
 * - 附件上传固定走 Express `/api/mobile/v1/attachments`（201 视为成功），不再使用旧 `/api/mobile/upload`。
 */
import { API_BASE } from '../utils/config'
import { getSession } from '../utils/session'
import {
  request,
  resolveUnauthorizedAction,
  canRetryInSameSession,
  clearInvalidSessionIfStillCurrent,
} from '../utils/request'
import { ApiResult, buildApiResult, buildNetworkErrorResult } from '../utils/api'

export type ApiRouteKind = 'express-v1' | 'wechat-auth' | 'legacy-mobile' | 'other'

export const EXPRESS_V1_PREFIX = '/api/mobile/v1'
export const LEGACY_WORKER_FORBIDDEN = 'LEGACY_WORKER_FORBIDDEN'
export const NON_V1_PATH_FORBIDDEN = 'NON_V1_PATH_FORBIDDEN'

function matchesPrefix(path: string, prefix: string): boolean {
  if (path === prefix) return true
  const next = path.charAt(prefix.length)
  return path.startsWith(prefix) && (next === '/' || next === '?')
}

/** 路径分类：明确区分 Express v1、微信认证、旧 Worker /api/mobile/*（非 v1）与其他路径。 */
export function classifyApiPath(path: string): ApiRouteKind {
  const p = String(path || '').trim()
  if (!p || p.indexOf('://') >= 0 || p.indexOf('//') === 0) return 'other'
  if (matchesPrefix(p, EXPRESS_V1_PREFIX)) return 'express-v1'
  if (matchesPrefix(p, '/api/wechat-auth')) return 'wechat-auth'
  if (p === '/api/mobile' || p.indexOf('/api/mobile/') === 0) return 'legacy-mobile'
  return 'other'
}

function hasPathTraversal(path: string): boolean {
  const pure = path.split('?')[0].toLowerCase()
  return pure.split('/').some((seg) => seg === '..' || seg === '%2e%2e')
}

export interface CommonRequestOptions {
  method?: 'GET' | 'POST'
  path: string
  data?: Record<string, any>
  timeout?: number
  dedupe?: boolean
  skipAuthRetry?: boolean
  /** 幂等键：非 GET 请求时若 data.clientRequestId 未提供则注入 body.clientRequestId */
  idempotencyKey?: string
}

function forbiddenResult<T>(path: string): ApiResult<T> {
  const legacy = classifyApiPath(path) === 'legacy-mobile'
  const errorCode = legacy ? LEGACY_WORKER_FORBIDDEN : NON_V1_PATH_FORBIDDEN
  const message = legacy
    ? '公共业务请求入口禁止调用旧 Worker 接口（仅允许 /api/mobile/v1/*）'
    : '公共业务请求入口仅允许 /api/mobile/v1/* 路径'
  return {
    ok: false,
    status: 0,
    body: { success: false, code: errorCode, errorCode, message } as unknown as T,
    message,
    data: undefined,
  }
}

export function mobileApiRequest<T = any>(opt: CommonRequestOptions): Promise<ApiResult<T>> {
  const path = String((opt && opt.path) || '').trim()
  if (classifyApiPath(path) !== 'express-v1' || hasPathTraversal(path)) {
    return Promise.resolve(forbiddenResult<T>(path))
  }
  const method = opt.method === 'POST' ? 'POST' : 'GET'
  let data = opt.data
  if (method === 'POST' && opt.idempotencyKey && !(data && data.clientRequestId)) {
    data = { ...(data || {}), clientRequestId: opt.idempotencyKey }
  }
  return request<T>(path, {
    method,
    data,
    timeout: opt.timeout,
    dedupe: opt.dedupe,
    skipAuthRetry: opt.skipAuthRetry,
  }).then(
    (res) => buildApiResult<T>(res),
    (err) => buildNetworkErrorResult<T>(err),
  )
}

export function mobileApiGet<T = any>(
  path: string,
  opt?: { timeout?: number; skipAuthRetry?: boolean },
): Promise<ApiResult<T>> {
  return mobileApiRequest<T>({ path, method: 'GET', timeout: opt && opt.timeout, skipAuthRetry: opt && opt.skipAuthRetry })
}

export function mobileApiPost<T = any>(
  path: string,
  data?: Record<string, any>,
  opt?: { timeout?: number; dedupe?: boolean; idempotencyKey?: string },
): Promise<ApiResult<T>> {
  return mobileApiRequest<T>({
    path,
    method: 'POST',
    data,
    timeout: opt && opt.timeout,
    dedupe: opt && opt.dedupe,
    idempotencyKey: opt && opt.idempotencyKey,
  })
}

const V1_ATTACHMENT_PATH = '/api/mobile/v1/attachments'
const UPLOAD_TIMEOUT = 60000

function uploadAttachmentOnce(filePath: string, slot: string | undefined, token: string | null): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: API_BASE + V1_ATTACHMENT_PATH,
      filePath,
      name: 'file',
      formData: slot ? { slot } : {},
      header: token ? { Authorization: 'Bearer ' + token } : {},
      timeout: UPLOAD_TIMEOUT,
      success: (res) => {
        let body: any = {}
        try {
          body = res.data ? JSON.parse(res.data) : {}
        } catch (_err) {
          body = { success: false, code: 'INVALID_UPLOAD_RESPONSE', errorCode: 'INVALID_UPLOAD_RESPONSE', message: '上传响应格式异常', raw: String(res.data || '').slice(0, 120) }
        }
        resolve({ status: res.statusCode, body })
      },
      fail: (err) => reject(err),
    })
  })
}

/**
 * 上传私有附件到 Express /api/mobile/v1/attachments（HTTP 201 + body.success 判定）。
 * 401 处理直接复用 request.ts 的会话隔离与失效决策状态机（resolveUnauthorizedAction / canRetryInSameSession /
 * clearInvalidSessionIfStillCurrent），与普通业务请求完全同口径：
 * - 会话已退出或切换（sessionId 改变）→ 不刷新新账号 Token、不重试、不清当前新会话；
 * - 同一会话 Token 已被并发刷新轮换 → 直接用当前新 Token 重试最多 1 次（不重复刷新）；
 * - 同一会话 Token 未变 → 单飞刷新后复核 sessionId/Token 再重试 1 次；刷新失败或重试仍 401 仅清理原失效会话
 *   （clearInvalidSessionIfStillCurrent 原子校验 sessionId 与 Token），绝不误清新登录会话。
 */
export async function uploadMobileAttachment(filePath: string, slot?: string): Promise<ApiResult<any>> {
  const session = getSession()
  const tokenAtStart: string | null = session ? session.token : null
  const sessionIdAtStart: string | null = session ? session.sessionId : null
  try {
    const first = await uploadAttachmentOnce(filePath, slot, tokenAtStart)
    if (first.status !== 401 || !tokenAtStart || !sessionIdAtStart) {
      return buildApiResult<any>({ status: first.status, data: first.body })
    }
    const action = await resolveUnauthorizedAction(tokenAtStart, sessionIdAtStart)
    if (action.kind !== 'retry') {
      return buildApiResult<any>({ status: first.status, data: first.body })
    }
    // 检查与 wx.uploadFile 派发之间无 await（原子）
    if (!canRetryInSameSession(sessionIdAtStart, action.retryToken)) {
      return buildApiResult<any>({ status: first.status, data: first.body })
    }
    const retried = await uploadAttachmentOnce(filePath, slot, action.retryToken)
    if (retried.status === 401) {
      clearInvalidSessionIfStillCurrent(sessionIdAtStart, action.retryToken)
    }
    return buildApiResult<any>({ status: retried.status, data: retried.body })
  } catch (e) {
    return buildNetworkErrorResult<any>(e)
  }
}
