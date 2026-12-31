import { getSession } from '../../utils/session'
import { wechatLogin, bindEmployee, completeLogin, AuthError } from '../../utils/auth'
import { WECHAT_MOCK_LOGIN_CODE } from '../../utils/config'

Page({
  data: {
    step: 'wechat',
    phone: '',
    password: '',
    bindTicket: '',
    showPwd: false,
    loading: false,
    err: '',
  },

  onLoad() {
    if (getSession()) wx.switchTab({ url: '/pages/home/home' })
  },

  onPhoneInput(e: any) {
    this.setData({ phone: e.detail.value, err: '' })
  },

  onPwdInput(e: any) {
    this.setData({ password: e.detail.value, err: '' })
  },

  togglePwd() {
    this.setData({ showPwd: !this.data.showPwd })
  },

  errorText(e: any, fallback: string): string {
    if (e && e.name === 'AuthError') {
      const ae = e as AuthError
      if (ae.status === 401) return '员工账号或密码错误，或微信凭证已失效'
      if (ae.status === 403) return ae.message || '员工账号已停用，请联系管理员'
      if (ae.status === 409) return ae.message || '微信与员工账号绑定关系冲突，请联系管理员'
      if (ae.status === 423) return ae.message || '登录失败次数过多，请稍后重试'
      return ae.message || fallback
    }
    return fallback
  },

  async finishLogin(data: any) {
    const session = await completeLogin(data)
    if (session.mustChangePassword) {
      wx.redirectTo({ url: '/pages/password/password?force=1' })
    } else {
      wx.switchTab({ url: '/pages/home/home' })
    }
  },

  async onWechatLogin() {
    if (this.data.loading) return
    this.setData({ loading: true, err: '' })
    try {
      const data = await wechatLogin(WECHAT_MOCK_LOGIN_CODE || undefined)
      if (data.bound) {
        await this.finishLogin(data)
        return
      }
      this.setData({ step: 'bind', bindTicket: String(data.bindTicket || ''), err: '' })
    } catch (e: any) {
      this.setData({ err: this.errorText(e, '微信登录失败，请稍后重试') })
    } finally {
      this.setData({ loading: false })
    }
  },

  async onSubmit() {
    if (this.data.loading) return
    if (this.data.step !== 'bind') {
      await this.onWechatLogin()
      return
    }
    const phone = String(this.data.phone || '').trim()
    const password = String(this.data.password || '')
    if (!/^1\d{10}$/.test(phone)) {
      this.setData({ err: '请输入绑定员工账号的 11 位手机号' })
      return
    }
    if (!password) {
      this.setData({ err: '请输入员工账号密码' })
      return
    }
    this.setData({ loading: true, err: '' })
    try {
      const data = await bindEmployee(String(this.data.bindTicket || ''), phone, password)
      await this.finishLogin(data)
    } catch (e: any) {
      this.setData({ err: this.errorText(e, '员工账号绑定失败') })
    } finally {
      this.setData({ loading: false })
    }
  },

  onBackToWechat() {
    this.setData({ step: 'wechat', bindTicket: '', password: '', err: '' })
  },
})
