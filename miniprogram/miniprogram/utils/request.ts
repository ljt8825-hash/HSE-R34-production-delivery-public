import { API_BASE } from './config'
import {
  clearSession,
  getSession,
  goLogin,
  patchSession,
} from './session'

// 业务请求默认超时沿用既有 25000ms：hazard/form.ts 的 AI 识图 apiPost 未显式传 timeout，避免默认降为 15s 收紧其既有预算；
// 登录态刷新默认 15s，照片上传沿用既有 60s。调用方仍可通过 options.timeout 覆盖。
const DEFAULT_TIMEOUT = 25000
const REFRESH_TIMEOUT = 15000
const UPLOAD_TIMEOUT = 60000
const REFRESH_PATH = '/api/wechat-auth/refresh'

interface SessionRefreshResponse {
  code?: number
  success?: boolean
  data?: {
    accessToken?: string
    refreshToken?: string
    expiresIn?: number
  }
  message?: string
}

export interface RequestOptions {
  method?: 'GET' | 'POST'
  data?: Record<string, any> | string
  timeout?: number
  /** 是否带 Authorization 头并启用 401 自动刷新/跳登录；默认 true（登录、绑定、刷新自身必须传 false） */
  auth?: boolean
  /**
   * 非 GET 写请求的并发去重：默认 true——仅对同一用户、相同 method + url + 请求体且「同时在飞（in-flight）」的请求复用底层请求 Promise，
   * 请求一完成立即清理 Map；GET/轮询永不合并，可显式传 dedupe: false 关闭。
   */
  dedupe?: boolean
  /**
   * 仅跳过 401 的全局刷新/清会话处理，照常携带 Bearer token，把 401 响应原样交调用方处理。
   * 用于「密码校验失败也返回 401」的接口（如 /api/wechat-auth/unbind 密码错误返回 401 BAD_CREDENTIALS），避免输错密码被误登出。
   */
  skipAuthRetry?: boolean
}

export interface ApiResponse<T = any> {
  status: number
  data: T
}

let refreshInFlight: Promise<boolean> | null = null
const inFlightWrites = new Map<string, Promise<ApiResponse<any>>>()

function isTimeoutErr(err: any): boolean {
  if (err && typeof err === 'object' && err.isTimeout) return true
  const msg = (err && (err.errMsg || err.message)) || ''
  return typeof msg === 'string' && /timeout|超时/i.test(msg)
}

function makeTimeoutError(message: string, rawErr?: any): Error {
  const err: Error & { isTimeout?: boolean; code?: string; errMsg?: string } = new Error(message)
  err.isTimeout = true
  err.code = 'MP_REQUEST_TIMEOUT'
  err.errMsg = (rawErr && rawErr.errMsg) || message
  return err
}

function makeUnauthorizedError(): Error {
  const err: Error & { status?: number; statusCode?: number } = new Error('登录态已失效')
  err.status = 401
  err.statusCode = 401
  return err
}

/** 仅在确认「当前仍是请求开始时的同一 sessionId 且 Token 未再变」时才清会话并跳登录（goLogin 内置登录页/在飞去重）。 */
export function clearInvalidSessionIfStillCurrent(expectedSessionId: string, expectedToken?: string | null): boolean {
  const current = getSession()
  if (!current || current.sessionId !== expectedSessionId) return false
  if (expectedToken !== undefined && current.token !== expectedToken) return false
  clearSession()
  goLogin()
  return true
}

export function canRetryInSameSession(expectedSessionId: string, retryToken: string): boolean {
  const current = getSession()
  return !!current && !!current.token && current.sessionId === expectedSessionId && current.token === retryToken
}

function doRefreshTokens(): Promise<boolean> {
  const session = getSession()
  const refreshToken = session && session.refreshToken
  if (!session || !refreshToken) return Promise.resolve(false)
  const sessionIdAtRefresh = session.sessionId

  return new Promise<boolean>((resolve) => {
    wx.request({
      url: API_BASE + REFRESH_PATH,
      method: 'POST',
      data: { refreshToken },
      header: {
        'Content-Type': 'application/json',
      },
      timeout: REFRESH_TIMEOUT,
      success: (res) => {
        const body = (res.data || {}) as SessionRefreshResponse
        const accessToken = body && body.data && body.data.accessToken
        if (res.statusCode === 200 && (body.success || body.code === 0) && accessToken) {
          const latest = getSession()
          // 刷新在飞期间若用户已退出或重新登录（sessionId/refreshToken 已变），丢弃旧刷新响应，不覆盖新会话
          if (!latest || latest.sessionId !== sessionIdAtRefresh || latest.refreshToken !== refreshToken) {
            resolve(false)
            return
          }
          const nextRefresh = (body.data && body.data.refreshToken) || refreshToken
          const expiresIn = (body.data && Number(body.data.expiresIn)) || 7200
          const patched = patchSession({
            token: String(accessToken),
            refreshToken: String(nextRefresh),
            expiresAt: Date.now() + expiresIn * 1000,
          })
          if (patched && patched.sessionId === sessionIdAtRefresh) {
            resolve(true)
            return
          }
        }
        resolve(false)
      },
      fail: () => {
        resolve(false)
      },
    })
  })
}

/** 单飞刷新：并发 401 共享同一个刷新 Promise；refreshInFlight 在结果交回调用方前清空。 */
export function refreshTokens(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight
  refreshInFlight = doRefreshTokens().then(
    (ok) => {
      refreshInFlight = null
      return ok
    },
    () => {
      refreshInFlight = null
      return false
    },
  )
  return refreshInFlight
}

export type UnauthorizedAction =
  | { kind: 'retry'; retryToken: string }
  | { kind: 'reject' }
  | { kind: 'expired' }

/**
 * 401 精确决策（sessionId + 起始 token 快照双重判定）：
 * (a) 当前 sessionId 与请求开始不一致（退出后新登录/换账号）→ reject（不重试、不清会话、不跳登录）；
 * (b) 请求开始无 Token，期间从无会话变为有 Token → reject（不借新身份重试、不清会话）；
 * (c) 同一 sessionId 内 Token 已被并发刷新轮换 → 用当前新 Token 重试最多 1 次（不重复刷新）；
 * (d) 同一 sessionId 内刷新失败且 Token 未变（或重试后仍 401 且会话未变，由调用方调 clearInvalidSessionIfStillCurrent）→ 清理该失效会话并走 goLogin 防抖；
 * (e) 请求期间用户主动退出（session 已清空）→ reject，保持无会话，不重复 clearSession / reLaunch。
 * 供本模块普通请求与 api/client.ts 私有附件上传共用，保证 401 会话隔离与失效处理单一口径。
 */
export async function resolveUnauthorizedAction(
  firstToken: string | null,
  startSessionId: string | null,
): Promise<UnauthorizedAction> {
  if (firstToken === null || !startSessionId) {
    return { kind: 'reject' }
  }

  const current = getSession()
  if (!current || !current.token || current.sessionId !== startSessionId) {
    return { kind: 'reject' }
  }

  if (current.token !== firstToken) {
    return { kind: 'retry', retryToken: current.token }
  }

  if (!current.refreshToken) {
    clearInvalidSessionIfStillCurrent(startSessionId, firstToken)
    return { kind: 'expired' }
  }

  await refreshTokens()
  const after = getSession()
  if (!after || !after.token || after.sessionId !== startSessionId) {
    return { kind: 'reject' }
  }
  if (after.token !== firstToken) {
    // 刷新成功或同会话内其他途径（如改密 patchToken）已轮换 Token：均只用当前新 Token 重试一次
    return { kind: 'retry', retryToken: after.token }
  }
  // 同一 sessionId 内刷新后 Token 仍未变化 → 确认该会话仍失效，清理并走 goLogin 防抖
  clearInvalidSessionIfStillCurrent(startSessionId, firstToken)
  return { kind: 'expired' }
}

function performRequest<T = any>(path: string, opt: RequestOptions, tokenOverride?: string): Promise<ApiResponse<T>> {
  const session = opt.auth === false ? null : getSession()
  const header: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  const bearerToken = opt.auth === false ? null : (tokenOverride !== undefined ? tokenOverride : (session && session.token))
  if (bearerToken) {
    header.Authorization = 'Bearer ' + bearerToken
  }

  return new Promise<ApiResponse<T>>((resolve, reject) => {
    wx.request({
      url: API_BASE + path,
      method: opt.method || 'GET',
      data: opt.data,
      header,
      timeout: opt.timeout && opt.timeout > 0 ? opt.timeout : DEFAULT_TIMEOUT,
      success: (res) => {
        resolve({
          status: res.statusCode,
          data: res.data as T,
        })
      },
      fail: (err) => {
        if (isTimeoutErr(err)) {
          reject(makeTimeoutError('请求超时，请检查网络后重试', err))
          return
        }
        reject(err)
      },
    })
  })
}

async function executeWithAuthRetry<T>(path: string, opt: RequestOptions): Promise<ApiResponse<T>> {
  const initialSession = opt.auth === false ? null : getSession()
  const tokenAtStart: string | null = initialSession ? initialSession.token : null
  const sessionIdAtStart: string | null = initialSession ? initialSession.sessionId : null

  const first = await performRequest<T>(path, opt, tokenAtStart || undefined)
  if (first.status !== 401 || opt.auth === false || opt.skipAuthRetry) return first

  const action = await resolveUnauthorizedAction(tokenAtStart, sessionIdAtStart)
  if (action.kind !== 'retry' || !sessionIdAtStart) return first

  // 最多重试一次；检查与 wx.request 派发之间无 await（原子），重试仍 401 时仅在同 sessionId 且 token 未变时清会话
  if (!canRetryInSameSession(sessionIdAtStart, action.retryToken)) return first
  const retried = await performRequest<T>(path, opt, action.retryToken)
  if (retried.status === 401) {
    clearInvalidSessionIfStillCurrent(sessionIdAtStart, action.retryToken)
  }
  return retried
}

function stableSerialize(value: any, seen: any[] = []): string {
  if (value === null || value === undefined) return 'null'
  const t = typeof value
  if (t === 'string') return JSON.stringify(value)
  if (t === 'number' || t === 'boolean') return String(value)
  if (t !== 'object') return JSON.stringify(String(value))
  if (seen.indexOf(value) >= 0) throw new Error('circular-json')
  const nextSeen = seen.concat([value])
  if (Array.isArray(value)) {
    return '[' + value.map((v) => stableSerialize(v, nextSeen)).join(',') + ']'
  }
  const obj = value as Record<string, any>
  const keys = Object.keys(obj).sort()
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableSerialize(obj[k], nextSeen)).join(',') + '}'
}

/** FNV-1a 短哈希：去重键不直接存明文请求体（避免密码等敏感串在 Map key 中出现）。 */
function hashText(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36) + '.' + s.length.toString(36)
}

function buildWriteDedupeKey(path: string, method: string, opt: RequestOptions): string | null {
  if (opt.dedupe === false || method === 'GET' || method === 'HEAD') return null
  let bodyText = ''
  try {
    bodyText = stableSerialize(opt.data === undefined ? null : opt.data)
  } catch (e) {
    return null
  }
  const session = opt.auth === false ? null : getSession()
  const tokenScope = session && session.token ? hashText(session.token) : 'anon'
  return `${method} ${path} t:${tokenScope} b:${hashText(bodyText)}`
}

function runWriteWithDedupe<T>(key: string | null, run: () => Promise<ApiResponse<T>>): Promise<ApiResponse<T>> {
  if (!key) {
    return run().then((res) => ({ status: res.status, data: res.data }))
  }
  const existing = inFlightWrites.get(key)
  if (existing) {
    return existing.then((res) => ({ status: res.status, data: res.data as T }))
  }
  // tracked 的清理回调先于所有 await 续体执行，确保完成后立即释放 Map，后续串行重发/循环提交绝不被误合并
  const tracked: Promise<ApiResponse<any>> = run().then(
    (res) => {
      if (inFlightWrites.get(key) === tracked) inFlightWrites.delete(key)
      return res
    },
    (err) => {
      if (inFlightWrites.get(key) === tracked) inFlightWrites.delete(key)
      throw err
    },
  )
  inFlightWrites.set(key, tracked)
  return tracked.then(
    (res) => ({ status: res.status, data: res.data as T }),
    (err) => {
      throw err
    },
  )
}

export function request<T = any>(path: string, options?: RequestOptions): Promise<ApiResponse<T>> {
  const opt = options || {}
  const method = (opt.method || 'GET').toUpperCase()
  const normalizedOpt: RequestOptions = {
    ...opt,
    method: method === 'POST' ? 'POST' : 'GET',
  }
  const dedupeKey = buildWriteDedupeKey(path, method, opt)
  return runWriteWithDedupe<T>(dedupeKey, () => executeWithAuthRetry<T>(path, normalizedOpt))
}

interface UploadOnceResult {
  statusCode: number
  body: any
  rawData: string
}

function uploadPhotoOnce(filePath: string, token: string | null): Promise<UploadOnceResult> {
  return new Promise<UploadOnceResult>((resolve, reject) => {
    // R27 WP-C：正式业务照片统一落 PG 附件底座（/api/mobile/v1/attachments），不再写旧飞书通道
    wx.uploadFile({
      url: API_BASE + '/api/mobile/v1/attachments',
      filePath,
      name: 'file',
      formData: { slot: 'scene' },
      header: token ? { Authorization: 'Bearer ' + token } : {},
      timeout: UPLOAD_TIMEOUT,
      success: (res) => {
        let body: any = {}
        try {
          body = JSON.parse(res.data || '{}')
        } catch (e) {
          body = {}
        }
        const attachmentId = body && body.data && (body.data.attachmentId || body.data.id)
        if (res.statusCode >= 200 && res.statusCode < 300 && body && body.success !== false && attachmentId) {
          body = { success: true, file_token: 'v1:' + String(attachmentId), attachment_id: String(attachmentId), data: body.data }
        }
        resolve({
          statusCode: res.statusCode,
          body,
          rawData: res.data,
        })
      },
      fail: (err) => {
        if (isTimeoutErr(err)) {
          reject(makeTimeoutError('照片上传超时，请检查网络后重试', err))
          return
        }
        reject(new Error('照片上传失败，请检查网络'))
      },
    })
  })
}

/**
 * 旧照片上传仍指向 /api/mobile/upload（飞书 file_token 契约），URL 不在 WP-E 中改动，统一留 R04 迁移到 /api/mobile/v1/attachments。
 * 401 行为补强：与 request() 一样先单飞刷新并重试一次，避免 accessToken 自然过期误踢登录；清理会话逻辑与全局一致。
 */
export async function uploadPhoto(filePath: string): Promise<string> {
  const session = getSession()
  const firstToken = session ? session.token : null
  const sessionIdAtStart = session ? session.sessionId : null
  let result = await uploadPhotoOnce(filePath, firstToken)

  if (result.statusCode === 401) {
    const action = await resolveUnauthorizedAction(firstToken, sessionIdAtStart)
    if (action.kind === 'retry' && sessionIdAtStart && canRetryInSameSession(sessionIdAtStart, action.retryToken)) {
      // 同一 sessionId 内重试最多 1 次；重试后仍 401 且会话未再变才清理该失效会话
      result = await uploadPhotoOnce(filePath, action.retryToken)
      if (result.statusCode === 401) {
        clearInvalidSessionIfStillCurrent(sessionIdAtStart, action.retryToken)
        throw makeUnauthorizedError()
      }
    } else if (result.statusCode === 401) {
      // (a)/(b)/(e) 或刷新失败已由 resolveUnauthorizedAction 内部按同会话规则处理：此处只把 401 抛回调用方
      throw makeUnauthorizedError()
    }
  }

  if (result.statusCode === 200 && result.body && result.body.success && result.body.file_token) {
    return String(result.body.file_token)
  }
  throw new Error('照片上传失败（HTTP ' + result.statusCode + '）：' + String(result.rawData || '').slice(0, 120))
}

/**
 * 旧照片下载（/api/mobile/photo?ft=<飞书 file_token>）：URL 与返回（本地临时路径 Promise<string>）保持不变。
 * 401 不主动 clearSession 踢登录（避免单张图片凭证异常触发全局登出），仅区分超时提示；R04 随附件接口一并迁移。
 */
export function downloadPhoto(fileToken: string): Promise<string> {
  const session = getSession()
  const ft = String(fileToken || '')
  const m = /^v1:(\d+)$/.exec(ft)
  return new Promise<string>((resolve, reject) => {
    wx.downloadFile({
      url: API_BASE + (m ? ('/api/mobile/v1/attachments/' + m[1] + '/content') : ('/api/mobile/photo?ft=' + encodeURIComponent(fileToken))),
      header: session ? { Authorization: 'Bearer ' + session.token } : {},
      timeout: UPLOAD_TIMEOUT,
      success: (res) => {
        if (res.statusCode === 200 && res.tempFilePath) {
          resolve(res.tempFilePath)
        } else {
          reject(new Error('图片加载失败'))
        }
      },
      fail: (err) => {
        if (isTimeoutErr(err)) {
          reject(makeTimeoutError('图片下载超时，请检查网络后重试', err))
          return
        }
        reject(new Error('图片加载失败'))
      },
    })
  })
}
