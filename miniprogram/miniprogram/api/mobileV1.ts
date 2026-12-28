/**
 * R03 WP2：微信身份认证与移动端个人资料 / 权限菜单 API。
 * 所有响应均为后端 Express 包裹格式：{ code, success, message, errorCode?, data }。
 */
import { request } from '../utils/request'
import {
  clearSession,
  clearSessionIfCurrent,
  Employee,
  getSession,
  patchSession,
  SessionMenuItem,
  SessionUser,
} from '../utils/session'

export interface ApiBody<T> {
  code?: number | string
  success?: boolean
  message?: string
  errorCode?: string
  data?: T
}

export interface WechatLoginResult {
  bound: boolean
  token?: string
  accessToken?: string
  refreshToken?: string
  expiresIn?: number
  bindTicket?: string
  employeeCode?: string
  user?: SessionUser & { department?: string }
}

export interface WechatRefreshResult {
  token?: string
  accessToken?: string
  refreshToken?: string
  expiresIn?: number
}

export interface MeDto {
  user: SessionUser
  employee: {
    employeeId: number
    employeeCode: string
    employeeName: string
    department?: string
    name?: string
    employee_code?: string
    /** 可选业务岗位/网格等级/中文业务角色：后端 /me 暂未下发时不覆盖本地已有非空值 */
    position?: string
    grid_level?: string
    role?: string
    phone?: string
  }
  position?: string
  grid_level?: string
  appid?: string
  binding?: {
    bound: boolean
    boundAt?: string | null
  }
  personas: string[]
  permissions: string[]
  menus: SessionMenuItem[]
}

interface MeEnvelope {
  code?: number | string
  success?: boolean
  message?: string
  data?: MeDto
}

function asObjectBody<T>(raw: unknown): ApiBody<T> {
  if (raw && typeof raw === 'object') return raw as ApiBody<T>
  return { success: false, message: '服务响应格式异常' }
}

/** 调用 wx.login 获取一次性 code。 */
export function wxLoginCode(): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    wx.login({
      success: (res) => {
        if (res.code) resolve(res.code)
        else reject(new Error('微信登录凭证获取失败'))
      },
      fail: (err) => reject(new Error((err && err.errMsg) || '微信登录失败')),
    })
  })
}

export async function wechatLogin(code: string): Promise<ApiBody<WechatLoginResult>> {
  const res = await request<ApiBody<WechatLoginResult>>('/api/wechat-auth/login', {
    method: 'POST',
    auth: false,
    data: { code },
  })
  return asObjectBody<WechatLoginResult>(res.data)
}

export async function bindWechatAccount(input: {
  bindTicket: string
  username: string
  password: string
}): Promise<ApiBody<WechatLoginResult>> {
  const res = await request<ApiBody<WechatLoginResult>>('/api/wechat-auth/bind', {
    method: 'POST',
    auth: false,
    data: {
      bindTicket: input.bindTicket,
      username: input.username,
      password: input.password,
    },
  })
  return asObjectBody<WechatLoginResult>(res.data)
}

export async function refreshWechatSession(refreshToken: string): Promise<ApiBody<WechatRefreshResult>> {
  const res = await request<ApiBody<WechatRefreshResult>>('/api/wechat-auth/refresh', {
    method: 'POST',
    auth: false,
    data: { refreshToken },
  })
  return asObjectBody<WechatRefreshResult>(res.data)
}

export async function unbindWechat(input: {
  password: string
  refreshToken?: string
}): Promise<ApiBody<{ unbound: boolean }>> {
  const res = await request<ApiBody<{ unbound: boolean }>>('/api/wechat-auth/unbind', {
    method: 'POST',
    data: input,
    // unbind 密码错误时 Express 返回 401 BAD_CREDENTIALS（server/routes/wechatAuth.js），需带 token 但把 401 留给页面提示，不能误清会话
    skipAuthRetry: true,
  })
  const body = asObjectBody<{ unbound: boolean }>(res.data)
  // 解绑成功会同时吊销服务端会话，本地同步清理登录态，保证登出/解绑后会话一致
  if (res.status === 200 && body && body.success) {
    clearSession()
  }
  return body
}

export async function fetchMe(): Promise<MeDto> {
  const res = await request<MeEnvelope>('/api/mobile/v1/me', { method: 'GET' })
  const body = (res.data && typeof res.data === 'object') ? res.data : null
  if (res.status === 200 && body && body.success && body.data) {
    return body.data
  }
  throw new Error((body && body.message) || ('获取个人信息失败（HTTP ' + res.status + '）'))
}

function firstNonEmpty(...values: unknown[]): string {
  for (const v of values) {
    if (typeof v === 'string' && v.trim() !== '') return v
  }
  return ''
}

/**
 * 将 /api/mobile/v1/me 合并到 Employee 快照（非破坏性合并）：
 * - 系统角色码 me.user.role 只写入 systemRole（以及 session.user.role），绝不覆盖中文业务角色 employee.role；
 * - position / grid_level / department 仅在后端显式下发非空新值时更新，否则保留 previousEmployee 中已有值，绝不清空；
 * - 权限只来自 me.permissions（后端下发），前端绝不按 role/position/部门自行推断权限。
 */
export function mapMeToEmployee(me: MeDto, previousEmployee?: Employee): Employee {
  const prev = previousEmployee || ({} as Employee)
  const emp = me.employee || ({} as MeDto['employee'])
  const businessRole = firstNonEmpty(emp.role, prev.role)
  const systemRole = firstNonEmpty(me.user && me.user.role, prev.systemRole)
  const phone = firstNonEmpty(emp.phone, prev.phone)
  const next: Employee = {
    name: firstNonEmpty(emp.employeeName, emp.name, prev.name),
    employee_code: firstNonEmpty(emp.employeeCode, emp.employee_code, prev.employee_code),
    department: firstNonEmpty(emp.department, prev.department),
    position: firstNonEmpty(emp.position, me.position, prev.position),
    grid_level: firstNonEmpty(emp.grid_level, me.grid_level, prev.grid_level),
    employeeId: typeof emp.employeeId === 'number' ? emp.employeeId : prev.employeeId,
    role: businessRole || undefined,
    systemRole: systemRole || undefined,
  }
  if (phone) next.phone = phone
  if (prev.superior) next.superior = prev.superior
  if (prev.env) next.env = prev.env
  return next
}

/**
 * 将 /me 写入当前会话；若提供 expectedSessionId 或当前 user.id 与 me.user.id 不一致（旧会话迟到响应），
 * 直接跳过写入并返回 false，绝不覆盖新会话或另一账号。
 */
export function applyMeToSession(me: MeDto, expectedSessionId?: string): boolean {
  const current = getSession()
  if (!current) return false
  if (expectedSessionId !== undefined && current.sessionId !== expectedSessionId) return false
  if (current.user && current.user.id && me.user && me.user.id && Number(current.user.id) !== Number(me.user.id)) return false
  patchSession({
    employee: mapMeToEmployee(me, current.employee),
    permissions: me.permissions ? [...me.permissions] : [],
    personas: me.personas ? [...me.personas] : [],
    menus: me.menus ? me.menus.map((m) => ({ ...m })) : [],
    user: {
      id: me.user.id,
      username: me.user.username,
      realName: me.user.realName,
      role: me.user.role,
    },
  })
  return true
}

export interface LogoutWechatResult {
  ok: boolean
  /** 服务端是否确认吊销（无本地会话/无 Token 时视为已处于登出态返回 true） */
  revoked: boolean
  /** 本次是否实际清除了本地会话（若会话已被新登录替换则返回 false，且不会误清新会话） */
  localCleared: boolean
  alreadyLoggedOut?: boolean
  message?: string
}

/**
 * 退出登录（区别于 unbindWechat 解除微信绑定）：
 * - 调用 Express POST /api/auth/logout（body 带 refreshToken 同时吊销 access/refresh jti）；
 * - skipAuthRetry: true，登出本身遇 401 不触发刷新重试；
 * - 服务端确认 2xx 且 success !== false 后才清理本地会话（且仅清理发起登出的同一 sessionId）；
 * - 服务端吊销失败/网络异常时不伪装登出成功，保留本地会话并返回失败原因供页面提示重试；
 * - 绝不修改 wechat_user_bindings 绑定关系，用户下次可直接微信一键登录。
 */
export async function logoutWechat(): Promise<LogoutWechatResult> {
  const start = getSession()
  if (!start || !start.token) {
    const localCleared = start ? clearSessionIfCurrent(start.sessionId) : true
    return { ok: true, revoked: true, localCleared, alreadyLoggedOut: true, message: '已退出登录' }
  }
  const sessionIdAtStart = start.sessionId
  try {
    const res = await request<any>('/api/auth/logout', {
      method: 'POST',
      data: { refreshToken: start.refreshToken || '' },
      skipAuthRetry: true,
      timeout: 15000,
    })
    const body = res.data || {}
    const ok = res.status >= 200 && res.status < 300 && body.success !== false
    if (!ok) {
      return {
        ok: false,
        revoked: false,
        localCleared: false,
        message: String(body.message || '退出失败（HTTP ' + res.status + '），请重试'),
      }
    }
    const localCleared = clearSessionIfCurrent(sessionIdAtStart)
    return {
      ok: true,
      revoked: true,
      localCleared,
      message: String(body.message || '登出成功'),
    }
  } catch (e) {
    const msg = (e && ((e as any).message || (e as any).errMsg)) || ''
    return {
      ok: false,
      revoked: false,
      localCleared: false,
      message: /timeout|超时/i.test(String(msg)) ? '退出请求超时，请重试' : '网络异常，退出未完成，请重试',
    }
  }
}

export function hasAnyPerm(permissions: string[] | undefined, codes: string[]): boolean {
  const perms = Array.isArray(permissions) ? permissions : []
  return codes.some((code) => perms.indexOf(code) >= 0)
}
