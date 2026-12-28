import { request } from '../../utils/request'
import { loadMeLegacyShape } from '../../api/p04PageSwitch'
import { loadMyInductionsPage, loadMyEducationStatusPage } from '../../api/p06PageSwitch'
import { requireSession, getSession, goLogin, Employee, maskPhone } from '../../utils/session'
import { APP_VERSION } from '../../utils/config'
import { logoutWechat } from '../../api/mobileV1'
import { updateMyContactProfile } from '../../api/r05BusinessWrite'

interface EduKvRow {
  label: string
  value: string
}

interface InductionRowView {
  id: string
  statusCode: string
  statusText: string
  statusCls: string
  versionText: string
  hiredText: string
}

const IND_PAGE_SIZE = 10

function channelText(channel: string): string {
  if (channel === 'v1') return 'v1 只读接口'
  if (channel === 'v1_failed_fallback_legacy') return '兼容旧通道（v1 404/501 受控回退）'
  if (channel === 'legacy') return '旧通道（v1 总开关关闭）'
  return channel || 'v1 只读接口'
}

function orDash(v: any): string {
  if (v === undefined || v === null || String(v).trim() === '') return '—'
  return String(v)
}

function dateOnly(v: any): string {
  const s = String(v || '').trim()
  return s ? s.slice(0, 10) : '—'
}

function completionMethodLabel(v: any): string {
  const code = String(v || '')
  if (code === 'review_approved') return '审核通过（review_approved）'
  if (code === 'manual') return '人工登记（manual）'
  if (code === 'migrated') return '迁移导入（migrated）'
  return orDash(v)
}

function recordStatusLabel(v: any): string {
  const code = String(v || '')
  if (code === 'active') return '有效'
  if (code === 'voided') return '已作废'
  return orDash(v)
}

function approvalStatusMeta(code: string): { label: string; cls: string } {
  if (code === 'pending') return { label: '待审批', cls: 'tag-warn' }
  if (code === 'approved') return { label: '已通过', cls: 'tag-ok' }
  if (code === 'rejected') return { label: '已驳回', cls: 'tag-danger' }
  return { label: code || '—', cls: 'tag' }
}

function p06ErrorText(kind: string, status: number, body: any, channel: string): string {
  const serverMsg = body && body.message ? String(body.message) : ''
  if (status === 403) return kind + '无权限查看（403）'
  if (status === 401) return '登录态已失效，请重新登录（401）'
  if (status === 0) return serverMsg || '网络异常，请检查网络后重试'
  if ((status === 404 || status === 501) && channel === 'v1_failed_fallback_legacy') {
    return kind + '接口暂未就绪，兼容旧通道亦不可用（HTTP ' + status + '）'
  }
  return serverMsg || (kind + '加载失败（HTTP ' + status + '）')
}

Page({
  data: {
    employee: {
      employee_code: '',
      name: '',
      department: '',
      position: '',
      grid_level: '',
      role: '',
      superior: '',
    } as Employee,
    phoneMasked: '',
    contactPhoneText: '',
    contactPhoneInput: '',
    profileEditOpen: false,
    profileSaving: false,
    profileMessage: '',
    profileLastStatus: 0,
    avatarText: '',
    version: APP_VERSION,
    pending: 0,
    done: 0,
    isManager: false,
    isHazard: false,
    // 三级教育快照（edu/status 只读）
    eduLoading: false,
    eduError: '',
    eduForbidden: false,
    eduAuthExpired: false,
    eduHasRecord: false,
    eduStatusCode: '',
    eduStatusText: '',
    eduStatusTag: 'tag',
    eduRows: [] as EduKvRow[],
    eduEmptyText: '',
    eduChannel: '',
    eduChannelText: '',
    // 入职审批记录（inductions 只读）
    indLoading: false,
    indLoadingMore: false,
    indError: '',
    indForbidden: false,
    indAuthExpired: false,
    indRows: [] as InductionRowView[],
    indPage: 1,
    indHasMore: false,
    indEmptyText: '',
    indChannel: '',
    indChannelText: '',
  },

  onShow() {
    const session = requireSession()
    if (!session) return
    this.applyEmployee(session.employee)
    const role = String(session.employee.role || '')
    this.setData({
      isManager: role === '公司管理' || role === '经理',
      isHazard: String(session.employee.department || '') === '安环管理部',
    })
    this.refresh()
    this.refreshWork()
    this.loadEduStatus()
    this.loadInductions(true)
  },

  async refreshWork() {
    try {
      const res = await request<any>('/api/mobile/inbox')
      const body = res.data || {}
      if (res.status === 200 && body.success) {
        this.setData({
          pending: Number(body.pending_count) || 0,
          done: Number(body.monthly_done_count) || Number(body.done_count) || 0,
        })
      }
    } catch (e) {
      // 离线时保持默认 0
    }
  },

  applyEmployee(employee: Employee) {
    const name = String(employee.name || '')
    const current = getSession()
    const phone = String(employee.phone || (current && current.employee && current.employee.phone) || '').trim()
    const merged: Employee = phone && !employee.phone ? { ...employee, phone } : employee
    this.setData({
      employee: merged,
      phoneMasked: maskPhone(employee.employee_code),
      contactPhoneText: phone ? maskPhone(phone) : '未填写',
      avatarText: name ? name.slice(0, 1) : '巡',
    })
  },

  openProfileEdit() {
    const current = getSession()
    const phone = String((current && current.employee && current.employee.phone) || this.data.employee.phone || '')
    this.setData({ profileEditOpen: true, contactPhoneInput: phone, profileMessage: '' })
  },

  onContactPhoneInput(e: any) {
    const v = String((e && e.detail && e.detail.value) || '').replace(/[^\d]/g, '').slice(0, 11)
    this.setData({ contactPhoneInput: v })
  },

  cancelProfileEdit() {
    if (this.data.profileSaving) return
    this.setData({ profileEditOpen: false, contactPhoneInput: '', profileMessage: '' })
  },

  async saveContactProfile() {
    if (this.data.profileSaving) return
    const phone = String(this.data.contactPhoneInput || '').trim()
    this.setData({ profileSaving: true, profileMessage: '', profileLastStatus: 0 })
    try {
      const r = await updateMyContactProfile(phone)
      if (r.ok) {
        const current = getSession()
        if (current) this.applyEmployee(current.employee)
        this.setData({
          profileSaving: false,
          profileEditOpen: false,
          contactPhoneInput: '',
          profileMessage: '联系方式已更新（本人 employeeId 由服务端身份链确定）',
          profileLastStatus: r.status,
        })
        wx.showToast({ title: '联系方式已更新', icon: 'none' })
      } else {
        this.setData({
          profileSaving: false,
          profileMessage: r.message,
          profileLastStatus: r.status,
        })
        wx.showToast({ title: r.status === 404 ? '接口暂未上线（404）' : '联系方式未修改', icon: 'none' })
      }
    } catch (_e) {
      this.setData({ profileSaving: false, profileMessage: '网络异常，资料未修改', profileLastStatus: 0 })
    }
  },

  async refresh() {
    try {
      // HSE-R04-P04 WP-C：me 走 v1 /me 只读路由（可受控回退旧通道）
      const { res } = await loadMeLegacyShape()
      const body = (res && res.data) || {}
      const emp = body.employee || (body.data && body.data.employee)
      if (res && res.status === 200 && body.success && emp) this.applyEmployee(emp)
    } catch (e) {
      // 离线时沿用本地会话快照
    }
  },

  // ---------- 三级教育快照（GET /api/mobile/v1/edu/status，只读 SELF） ----------
  async loadEduStatus() {
    if (this.data.eduLoading) return
    this.setData({ eduLoading: true, eduError: '', eduForbidden: false, eduAuthExpired: false })
    try {
      const { res, channel } = await loadMyEducationStatusPage()
      const body = (res && res.data) || {}
      if (res && res.status === 200 && body.success && body.edu) {
        const edu = body.edu || {}
        const detail = edu.detail && typeof edu.detail === 'object' ? edu.detail : {}
        const code = String(edu.status || detail.completion_state || '')
        if (code === 'NO_RECORD') {
          this.setData({
            eduLoading: false,
            eduError: '',
            eduForbidden: false,
            eduAuthExpired: false,
            eduHasRecord: false,
            eduStatusCode: 'NO_RECORD',
            eduStatusText: '暂无三级教育完成记录',
            eduStatusTag: 'tag',
            eduRows: [],
            eduEmptyText: '服务端返回真实无记录状态 NO_RECORD（非接口异常，不推断已完成）',
            eduChannel: channel,
            eduChannelText: channelText(channel),
          })
          return
        }
        const stateText = code === 'completed' ? '已完成' : (code || '状态未下发')
        this.setData({
          eduLoading: false,
          eduError: '',
          eduForbidden: false,
          eduAuthExpired: false,
          eduHasRecord: true,
          eduStatusCode: code,
          eduStatusText: stateText,
          eduStatusTag: code === 'completed' ? 'tag-ok' : 'tag-warn',
          eduRows: [
            { label: '完成方式', value: completionMethodLabel(detail.completion_method) },
            { label: '完成日期', value: dateOnly(detail.completed_date) },
            { label: '记录状态', value: recordStatusLabel(detail.record_status) },
            { label: '员工编号', value: orDash(detail.employee_id) },
          ],
          eduEmptyText: '',
          eduChannel: channel,
          eduChannelText: channelText(channel),
        })
        return
      }
      const status = Number(res && res.status) || 0
      this.setData({
        eduLoading: false,
        eduError: p06ErrorText('三级教育状态', status, body, channel),
        eduForbidden: status === 403,
        eduAuthExpired: status === 401,
        eduHasRecord: false,
        eduStatusCode: '',
        eduStatusText: '',
        eduRows: [],
        eduEmptyText: '',
        eduChannel: channel,
        eduChannelText: channelText(channel),
      })
    } catch (_e) {
      this.setData({ eduLoading: false, eduError: '网络异常，请检查网络后重试' })
    }
  },

  onRetryEdu() {
    this.loadEduStatus()
  },

  // ---------- 本人入职审批记录（GET /api/mobile/v1/inductions，只读 SELF） ----------
  async loadInductions(reset: boolean) {
    if (this.data.indLoading || this.data.indLoadingMore) return
    const page = reset ? 1 : this.data.indPage + 1
    if (reset) {
      this.setData({ indLoading: true, indError: '', indForbidden: false, indAuthExpired: false })
    } else {
      this.setData({ indLoadingMore: true })
    }
    try {
      const { res, channel } = await loadMyInductionsPage({ page, pageSize: IND_PAGE_SIZE })
      const body = (res && res.data) || {}
      if (res && res.status === 200 && body.success) {
        const rawRows: any[] = Array.isArray(body.rows) ? body.rows : []
        const rows: InductionRowView[] = rawRows.map((r: any) => {
          const statusCode = String(r.approval_status || '')
          const st = approvalStatusMeta(statusCode)
          const ver = r.education_version !== undefined && r.education_version !== null && isFinite(Number(r.education_version))
            ? '教育版本 v' + Number(r.education_version)
            : '教育版本 —'
          return {
            id: String(r.id || ''),
            statusCode,
            statusText: st.label,
            statusCls: st.cls,
            versionText: ver,
            hiredText: dateOnly(r.hired_at),
          }
        })
        this.setData({
          indLoading: false,
          indLoadingMore: false,
          indRows: reset ? rows : this.data.indRows.concat(rows),
          indPage: Number(body.page) || page,
          indHasMore: !!body.hasMore,
          indError: '',
          indForbidden: false,
          indAuthExpired: false,
          indEmptyText: reset && !rows.length ? '暂无本人入职审批记录' : '',
          indChannel: channel,
          indChannelText: channelText(channel),
        })
        return
      }
      const status = Number(res && res.status) || 0
      this.setData({
        indLoading: false,
        indLoadingMore: false,
        indRows: reset ? [] : this.data.indRows,
        indHasMore: false,
        indError: p06ErrorText('入职记录', status, body, channel),
        indForbidden: status === 403,
        indAuthExpired: status === 401,
        indEmptyText: '',
        indChannel: channel,
        indChannelText: channelText(channel),
      })
    } catch (_e) {
      this.setData({
        indLoading: false,
        indLoadingMore: false,
        indError: '网络异常，请检查网络后重试',
      })
    }
  },

  onRetryInductions() {
    this.loadInductions(true)
  },

  onLoadMoreInductions() {
    if (!this.data.indHasMore || this.data.indLoading || this.data.indLoadingMore) return
    this.loadInductions(false)
  },

  goThreeViolations() {
    wx.navigateTo({ url: '/pages/vio/vio' })
  },

  goPassword() {
    wx.navigateTo({ url: '/pages/password/password' })
  },

  goRectify() {
    wx.setStorageSync('hse_mp_records_tab', 'rectify')
    wx.switchTab({ url: '/pages/records/records' })
  },

  goReview() {
    wx.setStorageSync('hse_mp_records_tab', 'review')
    wx.switchTab({ url: '/pages/records/records' })
  },

  goSub() {
    wx.setStorageSync('hse_mp_records_tab', 'sub')
    wx.switchTab({ url: '/pages/records/records' })
  },

  goHazardTodos() {
    wx.navigateTo({ url: '/pages/hazard/todos/todos' })
  },

  showAbout() {
    const session = getSession()
    wx.showModal({
      title: '关于',
      content:
        '昼巡日课本 v' + this.data.version + '\n' +
        '服务端：njbkxxhpt.cn\n' +
        '角色：' + ((session && session.employee.role) || '—'),
      showCancel: false,
      confirmText: '知道了',
    })
  },

  onLogout() {
    wx.showModal({
      title: '退出登录',
      content: '退出将注销当前服务端登录凭证，不会解除微信绑定。',
      confirmText: '退出',
      confirmColor: '#E5484D',
      success: (res) => {
        if (!res.confirm) return
        wx.showLoading({ title: '正在退出…', mask: true })
        logoutWechat()
          .then((r) => {
            wx.hideLoading()
            if (r.ok && r.revoked) {
              goLogin()
            } else {
              wx.showToast({ title: r.message || '退出失败，服务端会话吊销未成功，请重试', icon: 'none', duration: 3000 })
            }
          })
          .catch(() => {
            wx.hideLoading()
            wx.showToast({ title: '退出失败，请重试', icon: 'none', duration: 3000 })
          })
      },
    })
  },
})
