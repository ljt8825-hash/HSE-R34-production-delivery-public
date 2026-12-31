/**
 * 统一身份登录：微信 code → /api/wechat-auth/login → 未绑定则账号密码绑定 → /api/mobile/v1/me。
 * 安全约束：
 * - 微信身份只作为登录凭证，业务角色/权限由服务端按绑定员工账号返回；
 * - 客户端不提交 role，也不根据本地缓存自行授予权限；
 * - 停用员工、未绑定员工、绑定不一致均由服务端拒绝。
 */
import { request } from './request'
import { saveSession, Session, Employee } from './session'

export interface WechatLoginResult {
  bound: boolean
  token?: string
  accessToken?: string
  refreshToken?: string
  expiresIn?: number
  bindTicket?: string
  employeeCode?: string
  user?: any
  message?: string
  code?: string
}

export class AuthError extends Error {
  status: number
  code: string
  constructor(message: string, status: number, code: string) {
    super(message)
    this.name = 'AuthError'
    this.status = status
    this.code = code
  }
}

function readWxCode(mockCode?: string): Promise<string> {
  if (mockCode) return Promise.resolve(mockCode)
  return new Promise<string>((resolve, reject) => {
    wx.login({
      success: (res) => {
        if (res.code) resolve(res.code)
        else reject(new AuthError('微信登录凭证获取失败', 0, 'WX_LOGIN_FAILED'))
      },
      fail: () => reject(new AuthError('微信登录不可用，请稍后重试', 0, 'WX_LOGIN_FAILED')),
    })
  })
}

function unwrapAuthResponse(status: number, body: any, fallback: string): WechatLoginResult {
  if (status === 200 && body && body.success && body.data) {
    return body.data as WechatLoginResult
  }
  const message = (body && body.message) || fallback + '（HTTP ' + status + '）'
  const code = (body && body.errorCode) || (body && body.code) || 'AUTH_FAILED'
  throw new AuthError(message, status, String(code))
}

export async function wechatLogin(mockCode?: string): Promise<WechatLoginResult> {
  const code = await readWxCode(mockCode)
  const res = await request<any>('/api/wechat-auth/login', {
    method: 'POST',
    data: { code },
    auth: false,
  })
  return unwrapAuthResponse(res.status, res.data, '微信登录失败')
}

export async function bindEmployee(
  bindTicket: string,
  username: string,
  password: string,
): Promise<WechatLoginResult> {
  const res = await request<any>('/api/wechat-auth/bind', {
    method: 'POST',
    data: { bindTicket, username: String(username || '').trim(), password: String(password || '') },
    auth: false,
  })
  return unwrapAuthResponse(res.status, res.data, '员工账号绑定失败')
}

function normalizeEmployee(raw: any, loginData: WechatLoginResult): Employee {
  const src = raw || {}
  return {
    employee_code: String(src.employee_code || src.employeeCode || loginData.employeeCode || ''),
    name: String(src.name || src.employeeName || ''),
    department: String(src.department || ''),
    position: String(src.position || ''),
    grid_level: String(src.grid_level || ''),
    role: String(src.role || (loginData.user && loginData.user.role) || ''),
  }
}

/** 保存临时登录态后立即拉取服务端员工档案，再落盘完整会话。 */
export async function completeLogin(data: WechatLoginResult): Promise<Session> {
  const token = String(data.token || data.accessToken || '')
  if (!token) throw new AuthError('登录响应缺少令牌', 0, 'AUTH_TOKEN_MISSING')
  const expiresIn = Number(data.expiresIn) || 7200
  const provisional = normalizeEmployee(null, data)
  saveSession(token, expiresIn, provisional, false)
  try {
    const me = await request<any>('/api/mobile/v1/me')
    if (me.status === 200 && me.data && me.data.success) {
      const raw = me.data.employee || (me.data.data && me.data.data.employee) || null
      return saveSession(token, expiresIn, normalizeEmployee(raw, data), false)
    }
  } catch (e) {
    // v1/me 失败时保留最小会话，由后续 401 统一回登录页；不在此处伪造角色。
  }
  return saveSession(token, expiresIn, provisional, false)
}
