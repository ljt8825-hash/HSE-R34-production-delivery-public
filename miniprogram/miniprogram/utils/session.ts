/** 登录态（HSE JWT Session）本地存储与读写。绝不存储密码、bindTicket 或 session_key。 */

export interface Employee {
  employee_code: string
  name: string
  department: string
  position: string
  grid_level: string
  /** 中文业务角色/岗位身份标签（如“公司管理”“经理”），供旧页面展示与既有业务判断；绝不填英文系统角色码 */
  role?: string
  /** 英文系统角色码（users.role / JWT role，如 admin、grid_inspector），仅作系统身份标识；权限仍以 session.permissions 与后端校验为准 */
  systemRole?: string
  superior?: string
  env?: string
  employeeId?: number
  phone?: string
}

export interface SessionMenuItem {
  key: string
  title: string
  path: string
}

export interface SessionUser {
  id: number
  username: string
  realName: string
  role: string
}

export interface Session {
  token: string
  /** 会话唯一标识：每次新登录生成新值，同会话内刷新 Token 保持不变，退出清除时随会话一并移除 */
  sessionId: string
  expiresAt: number
  mustChangePassword: boolean
  employee: Employee
  refreshToken?: string
  permissions?: string[]
  personas?: string[]
  menus?: SessionMenuItem[]
  user?: SessionUser
}

export interface SaveHseSessionInput {
  accessToken: string
  refreshToken?: string
  expiresInSeconds?: number
  user: SessionUser
  employee: Employee
  permissions?: string[]
  personas?: string[]
  menus?: SessionMenuItem[]
}

const STORAGE_KEY = 'hse_mp_session'
const SESSION_RELATED_KEYS = [
  'hse_mp_token',
  'hse_mp_refresh_token',
  'hse_mp_permissions',
  'hse_mp_personas',
  'hse_mp_employee',
]

let sessionIdSeq = 0

function generateSessionId(): string {
  sessionIdSeq += 1
  return 's_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10) + '_' + sessionIdSeq.toString(36)
}

function readStoredSession(): Session | null {
  const raw = wx.getStorageSync(STORAGE_KEY)
  if (!raw || typeof raw !== 'object' || !(raw as Session).token) return null
  const session = raw as Session
  if (typeof session.sessionId !== 'string' || !session.sessionId) {
    // 兼容旧版本持久化会话：首次读取时补齐并落盘一次，后续读取沿用同一 sessionId，不随页面刷新变化
    session.sessionId = generateSessionId()
    wx.setStorageSync(STORAGE_KEY, session)
  }
  return session
}

export function getSession(): Session | null {
  const session = readStoredSession()
  if (!session) return null
  if (session.expiresAt && Date.now() >= session.expiresAt) {
    // accessToken 到期但仍有 refreshToken 时保留会话与 refreshToken，交由请求层单飞刷新；
    // 仅在无 refreshToken 可续期时才清除本地会话。
    if (!session.refreshToken) {
      wx.removeStorageSync(STORAGE_KEY)
      return null
    }
  }
  return session
}

/** 兼容旧页面签名：保存基础 token + 员工快照。 */
export function saveSession(
  token: string,
  expiresIn: number,
  employee: Employee,
  mustChangePassword: boolean,
): Session {
  const session: Session = {
    token,
    sessionId: generateSessionId(),
    expiresAt: Date.now() + Math.max(60, Number(expiresIn) || 7200) * 1000,
    mustChangePassword: !!mustChangePassword,
    employee,
  }
  wx.setStorageSync(STORAGE_KEY, session)
  return session
}

/** 保存微信绑定换得的 HSE 会话（access/refresh + 权限/菜单/用户快照）。 */
export function saveHseSession(input: SaveHseSessionInput): Session {
  const session: Session = {
    token: input.accessToken,
    sessionId: generateSessionId(),
    expiresAt: Date.now() + Math.max(60, Number(input.expiresInSeconds) || 7200) * 1000,
    mustChangePassword: false,
    employee: input.employee,
    permissions: input.permissions ? [...input.permissions] : [],
    personas: input.personas ? [...input.personas] : [],
    menus: input.menus ? input.menus.map((m) => ({ ...m })) : [],
    user: input.user,
  }
  if (input.refreshToken) session.refreshToken = input.refreshToken
  wx.setStorageSync(STORAGE_KEY, session)
  return session
}

/** 局部更新当前会话；无本地会话时返回 null（用 readStoredSession 避免 accessToken 刚过期时刷新结果无法落盘）。 */
export function patchSession(partial: Partial<Session>): Session | null {
  const current = readStoredSession()
  if (!current) return null
  // 局部更新（Token 刷新、改密换 token、资料回填等）始终沿用原 sessionId，绝不借 partial 篡改会话身份
  const next = { ...current, ...partial, sessionId: current.sessionId } as Session
  wx.setStorageSync(STORAGE_KEY, next)
  return next
}

/** 改密成功后服务端会重新签发会话，这里只替换 token 与有效期。 */
export function patchToken(token: string, expiresIn: number): void {
  patchSession({
    token,
    expiresAt: Date.now() + Math.max(60, Number(expiresIn) || 7200) * 1000,
    mustChangePassword: false,
  })
}

export function clearSession(): void {
  wx.removeStorageSync(STORAGE_KEY)
  SESSION_RELATED_KEYS.forEach((k) => wx.removeStorageSync(k))
}

/** 仅当本地当前会话仍为指定 sessionId 时才清除（防止旧登出/旧请求迟到响应误清新登录会话）。 */
export function clearSessionIfCurrent(expectedSessionId: string): boolean {
  if (!expectedSessionId) return false
  const current = readStoredSession()
  if (!current || current.sessionId !== expectedSessionId) return false
  clearSession()
  return true
}

let loginRedirecting = false

function isLoginPageRoute(): boolean {
  if (typeof getCurrentPages !== 'function') return false
  const pages = getCurrentPages()
  if (!pages || pages.length === 0) return false
  const route = String((pages[pages.length - 1] as any).route || '')
  return (route.charAt(0) === '/' ? route.slice(1) : route) === 'pages/login/login'
}

export function goLogin(): void {
  if (loginRedirecting || isLoginPageRoute()) return
  loginRedirecting = true
  wx.reLaunch({
    url: '/pages/login/login',
    complete: () => {
      loginRedirecting = false
    },
  })
}

/** 页面 onShow 调用：无有效登录态时跳登录页并返回 null。 */
export function requireSession(): Session | null {
  const session = getSession()
  if (!session) {
    goLogin()
    return null
  }
  return session
}

export function maskPhone(phone: string): string {
  const p = String(phone || '').replace(/\D/g, '')
  if (p.length !== 11) return p
  return p.slice(0, 3) + '****' + p.slice(7)
}
