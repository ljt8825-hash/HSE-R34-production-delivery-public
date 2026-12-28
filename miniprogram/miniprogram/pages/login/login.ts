import { getSession, saveHseSession, clearSessionIfCurrent, Employee, SessionUser } from '../../utils/session'
import {
  wxLoginCode,
  wechatLogin,
  bindWechatAccount,
  fetchMe,
  applyMeToSession,
  WechatLoginResult,
} from '../../api/mobileV1'

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  return fallback
}

Page({
  data: {
    mode: 'wechat' as 'wechat' | 'binding',
    bindTicket: '',
    username: '',
    password: '',
    showPwd: false,
    loading: false,
    err: '',
    autoLogging: false,
  },

  onLoad() {
    if (getSession()) {
      wx.switchTab({ url: '/pages/home/home' })
      return
    }
    this.startWechatLogin()
  },

  onUsernameInput(e: any) {
    this.setData({ username: e.detail.value, err: '' })
  },

  onPwdInput(e: any) {
    this.setData({ password: e.detail.value, err: '' })
  },

  togglePwd() {
    this.setData({ showPwd: !this.data.showPwd })
  },

  /** 登录/绑定成功后：先存 HSE token，再拉取 /me 填充员工与权限快照，最后进入首页。 */
  async completeLogin(d: WechatLoginResult): Promise<void> {
    const accessToken = d.accessToken || d.token || ''
    const user: SessionUser = d.user
      ? { id: d.user.id, username: d.user.username, realName: d.user.realName, role: d.user.role }
      : { id: 0, username: '', realName: '', role: '' }
    const placeholderEmployee: Employee = {
      employee_code: d.employeeCode || '',
      name: user.realName || '',
      department: (d.user && d.user.department) || '',
      position: '',
      grid_level: '',
      systemRole: user.role || undefined,
    }
    const saved = saveHseSession({
      accessToken,
      refreshToken: d.refreshToken,
      expiresInSeconds: d.expiresIn || 7200,
      user,
      employee: placeholderEmployee,
      permissions: [],
      personas: [],
      menus: [],
    })
    try {
      const me = await fetchMe()
      // 若 /me 返回前用户已切换会话/重新登录，applyMeToSession 返回 false，绝不覆盖新会话也不抢跳首页
      if (applyMeToSession(me, saved.sessionId)) {
        wx.switchTab({ url: '/pages/home/home' })
      }
    } catch (e) {
      // 仅清理本次登录创建的会话，避免迟到失败误清期间已建立的新会话
      clearSessionIfCurrent(saved.sessionId)
      throw e
    }
  },

  async startWechatLogin() {
    if (this.data.loading) return
    this.setData({ loading: true, autoLogging: true, err: '' })
    try {
      const code = await wxLoginCode()
      const body = await wechatLogin(code)
      const d = body.data
      if (body.success && d && d.bound && (d.accessToken || d.token)) {
        try {
          await this.completeLogin(d)
        } catch (e) {
          this.setData({ err: errorMessage(e, '获取员工身份信息失败，请重试') })
        }
        return
      }
      if (body.success && d && !d.bound && d.bindTicket) {
        // bindTicket 仅保存在页面内存 data，绝不写入 storage
        this.setData({ mode: 'binding', bindTicket: d.bindTicket, password: '', err: '' })
        wx.showToast({ title: '首次使用请绑定员工账号', icon: 'none', duration: 2600 })
        return
      }
      this.setData({ err: (body && body.message) || '微信登录失败，请稍后重试' })
    } catch (e) {
      this.setData({ err: errorMessage(e, '网络异常，请检查网络后重试') })
    } finally {
      this.setData({ loading: false, autoLogging: false, password: '' })
    }
  },

  async onBindSubmit() {
    if (this.data.loading) return
    const username = String(this.data.username || '').trim()
    const password = String(this.data.password || '')
    const bindTicket = String(this.data.bindTicket || '')

    if (!bindTicket) {
      this.setData({ password: '', err: '微信绑定凭证无效，请点击“重新微信授权”' })
      return
    }
    if (!username) {
      this.setData({ password: '', err: '请输入员工登录账号（用户名）' })
      return
    }
    if (!password) {
      this.setData({ err: '请输入密码' })
      return
    }

    this.setData({ loading: true, err: '' })
    try {
      const body = await bindWechatAccount({ bindTicket, username, password })
      // 请求完成后立即清空页面内存中的密码
      this.setData({ password: '' })
      const d = body.data
      if (body.success && d && (d.accessToken || d.token)) {
        try {
          await this.completeLogin(d)
          this.setData({ bindTicket: '' })
        } catch (e) {
          this.setData({ err: errorMessage(e, '获取员工身份信息失败，请重试') })
        }
        return
      }
      this.setData({ err: (body && body.message) || '绑定失败，请检查账号或密码' })
    } catch (e) {
      this.setData({ err: errorMessage(e, '网络异常，请检查网络后重试') })
    } finally {
      this.setData({ loading: false, password: '' })
    }
  },
})
