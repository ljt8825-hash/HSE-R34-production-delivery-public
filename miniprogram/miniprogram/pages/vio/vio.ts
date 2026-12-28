import { apiGet } from '../../utils/api'
import { requireSession, getSession } from '../../utils/session'
import { saveCheckDraft } from '../../utils/checkDraft'
import { loadThreeViolationsPage, loadThreeViolationDetailPage } from '../../api/p06PageSwitch'

interface StatusTab {
  key: string
  label: string
}

interface TvRowView {
  id: string
  rawId: string
  statusLabel: string
  statusCls: string
  violatorText: string
  driverText: string
  townText: string
  occurredText: string
}

interface DetailKvRow {
  label: string
  value: string
}

const TV_PAGE_SIZE = 10
const STATUS_TABS: StatusTab[] = [
  { key: '', label: '全部' },
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已驳回' },
]

function shortTime(v: any): string {
  const s = String(v || '').trim()
  return s ? s.replace('T', ' ').slice(0, 16) : '—'
}

function orDash(v: any): string {
  if (v === undefined || v === null || String(v).trim() === '') return '—'
  return String(v)
}

function reviewStatusMeta(raw: any): { label: string; cls: string } {
  const code = String(raw || '')
  if (code === 'pending') return { label: '待审核', cls: 'tag-warn' }
  if (code === 'approved') return { label: '已通过', cls: 'tag-ok' }
  if (code === 'rejected') return { label: '已驳回', cls: 'tag-danger' }
  return { label: code || '状态未下发', cls: 'tag' }
}

function channelLabel(channel: string): string {
  if (channel === 'v1') return 'v1 只读接口'
  if (channel === 'v1_failed_fallback_legacy') return '兼容旧通道（v1 404/501 受控回退）'
  if (channel === 'legacy') return '旧通道（v1 总开关关闭）'
  return channel || 'v1 只读接口'
}

function toRowView(r: any): TvRowView {
  const raw = r || {}
  const hasV1Id = raw.id !== undefined && raw.id !== null && /^\d+$/.test(String(raw.id))
  const status = reviewStatusMeta(raw.review_status || raw.reviewStatus)
  return {
    id: String(hasV1Id ? raw.id : (raw.record_id || '')),
    rawId: hasV1Id ? String(raw.id) : '',
    statusLabel: status.label,
    statusCls: status.cls,
    violatorText: orDash(raw.violator_name || raw.violation_people),
    driverText: orDash(raw.driver_name),
    townText: orDash(raw.township_code || raw.town || raw.grid),
    occurredText: shortTime(raw.occurred_at || raw.created_at || raw.inspection_time),
  }
}

function personDetailText(name: any, code: any, idVal: any): string {
  if (name !== undefined && name !== null && String(name).trim() !== '') {
    return String(name) + (code ? '（' + String(code) + '）' : '')
  }
  if (idVal !== undefined && idVal !== null && String(idVal) !== '') return '员工ID ' + String(idVal)
  return '—'
}

function toDetailRows(d: any): DetailKvRow[] {
  const detail = d && typeof d === 'object' ? d : {}
  const st = reviewStatusMeta(detail.review_status)
  const codeText = detail.review_status ? '（' + String(detail.review_status) + '）' : ''
  return [
    { label: '记录编号', value: orDash(detail.id) },
    { label: '审核状态', value: st.label + codeText },
    { label: '发生时间', value: shortTime(detail.occurred_at) },
    { label: '乡镇编码', value: orDash(detail.township_code) },
    { label: '违章人员', value: personDetailText(detail.violator_name, detail.violator_employee_code, detail.violator_employee_id) },
    { label: '驾驶员', value: personDetailText(detail.driver_name, detail.driver_employee_code, detail.driver_id) },
    { label: '车辆编号', value: orDash(detail.vehicle_id) },
    { label: '幂等键', value: orDash(detail.client_request_id) },
    { label: '创建时间', value: shortTime(detail.created_at) },
  ]
}

function ledgerErrorText(status: number, body: any, channel: string): string {
  const serverMsg = body && body.message ? String(body.message) : ''
  if (status === 403) return '无权限查看三违台账（403，当前角色未获授权）'
  if (status === 401) return '登录态已失效，请重新登录（401）'
  if (status === 0) return serverMsg || '网络异常，请检查网络后重试'
  if (status === 400) return serverMsg || '筛选参数不合法（400）'
  if ((status === 404 || status === 501) && channel === 'v1_failed_fallback_legacy') {
    return '三违台账接口暂未就绪，兼容旧通道亦不可用（HTTP ' + status + '）'
  }
  return serverMsg || ('三违台账加载失败（HTTP ' + status + '）')
}

function detailErrorText(status: number, body: any): string {
  const serverMsg = body && body.message ? String(body.message) : ''
  if (status === 403) return '无权查看该三违详情（403，仅限本人记录或有权限角色）'
  if (status === 404) return '三违记录不存在或已删除（404）'
  if (status === 401) return '登录态已失效，请重新登录（401）'
  if (status === 501) return serverMsg || '详情接口暂未就绪（501）'
  if (status === 0) return serverMsg || '网络异常，请检查网络后重试'
  return serverMsg || ('三违详情加载失败（HTTP ' + status + '）')
}

Page({
  data: {
    // 原三违行为选择（巡查上报链路）保留
    violations: [] as string[],
    loading: false,
    error: '',
    selected: '',
    tab: 'ledger' as string,
    // 三违台账（v1 只读）
    statusTabs: STATUS_TABS,
    reviewStatus: '',
    fromDate: '',
    toDate: '',
    ledgerItems: [] as TvRowView[],
    ledgerPage: 1,
    ledgerTotal: 0,
    ledgerHasMore: false,
    ledgerLoaded: false,
    ledgerLoading: false,
    ledgerLoadingMore: false,
    ledgerError: '',
    ledgerForbidden: false,
    ledgerAuthExpired: false,
    ledgerCanRetry: true,
    ledgerEmptyText: '',
    ledgerChannel: '',
    ledgerChannelText: '',
    // 详情弹层（GET /three-violations/:id）
    detailVisible: false,
    detailLoading: false,
    detailError: '',
    detailStatusCode: 0,
    detailCanRetry: false,
    detailId: '',
    detailRows: [] as DetailKvRow[],
  },

  onLoad(options: any) {
    if (!requireSession()) return
    const mode = String((options && options.mode) || '')
    const tab = mode === 'pick' ? 'pick' : 'ledger'
    this.setData({ tab, loading: tab === 'pick' })
    wx.setNavigationBarTitle({ title: tab === 'pick' ? '选择三违行为' : '三违台账' })
    if (tab === 'pick') this.load()
    else this.loadLedger(true)
  },

  onShow() {
    // 登录态校验沿用会话模块；列表加载由 onLoad / 筛选 / 分页显式触发，避免 onLoad+onShow 重复并发请求
    if (!getSession()) return
  },

  onSwitchPageTab(e: any) {
    const key = String(e.currentTarget.dataset.key || '')
    if ((key !== 'ledger' && key !== 'pick') || key === this.data.tab) return
    this.setData({ tab: key })
    wx.setNavigationBarTitle({ title: key === 'pick' ? '选择三违行为' : '三违台账' })
    if (key === 'pick') {
      if (!this.data.violations.length && !this.data.loading) this.load()
    } else if (!this.data.ledgerLoaded && !this.data.ledgerLoading) {
      this.loadLedger(true)
    }
  },

  // ---------- 原三违行为库选择（/api/mobile/patrol/meta 旧通道保持不变） ----------
  async load() {
    this.setData({ loading: true, error: '' })
    const res = await apiGet<any>('/api/mobile/patrol/meta')
    if (!res.ok) {
      this.setData({ loading: false, error: res.message || '三违行为库加载失败' })
      return
    }
    const list: string[] = (res.body && res.body.violation_types) || []
    this.setData({ violations: list, loading: false, error: list.length ? '' : '暂无三违行为库' })
  },

  onPick(e: any) {
    const value = String(e.currentTarget.dataset.value || '')
    if (!value) return
    saveCheckDraft({ violation: value })
    this.setData({ selected: value })
    const session = getSession()
    const role = String((session && session.employee.role) || '')
    const mode = role === '公司管理' ? 'co' : role === '经理' ? 'admin' : 'crew'
    wx.navigateTo({ url: '/pages/person/person?mode=' + mode })
  },

  onRetry() {
    this.load()
  },

  // ---------- 三违台账列表 / 筛选 / 分页 ----------
  async loadLedger(reset: boolean) {
    if (this.data.ledgerLoading || this.data.ledgerLoadingMore) return
    const page = reset ? 1 : this.data.ledgerPage + 1
    if (reset) {
      this.setData({
        ledgerLoading: true,
        ledgerError: '',
        ledgerForbidden: false,
        ledgerAuthExpired: false,
        ledgerCanRetry: true,
        ledgerEmptyText: '',
      })
    } else {
      this.setData({ ledgerLoadingMore: true })
    }

    try {
      const { res, channel } = await loadThreeViolationsPage({
        page,
        pageSize: TV_PAGE_SIZE,
        reviewStatus: this.data.reviewStatus || undefined,
        from: this.data.fromDate || undefined,
        to: this.data.toDate || undefined,
      })
      const body = (res && res.data) || {}
      if (res && res.status === 200 && body.success) {
        const rawRows: any[] = Array.isArray(body.rows) ? body.rows : []
        const rows = rawRows.map((r: any) => toRowView(r))
        const hasFilter = !!(this.data.reviewStatus || this.data.fromDate || this.data.toDate)
        this.setData({
          ledgerLoading: false,
          ledgerLoadingMore: false,
          ledgerLoaded: true,
          ledgerItems: reset ? rows : this.data.ledgerItems.concat(rows),
          ledgerPage: Number(body.page) || page,
          ledgerTotal: Number(body.total) || 0,
          ledgerHasMore: !!body.hasMore,
          ledgerError: '',
          ledgerForbidden: false,
          ledgerAuthExpired: false,
          ledgerCanRetry: true,
          ledgerEmptyText: reset && !rows.length ? (hasFilter ? '当前筛选条件下暂无三违记录' : '暂无三违记录') : '',
          ledgerChannel: channel,
          ledgerChannelText: channelLabel(channel),
        })
        return
      }
      const status = Number(res && res.status) || 0
      this.setData({
        ledgerLoading: false,
        ledgerLoadingMore: false,
        ledgerLoaded: true,
        ledgerItems: reset ? [] : this.data.ledgerItems,
        ledgerHasMore: false,
        ledgerError: ledgerErrorText(status, body, channel),
        ledgerForbidden: status === 403,
        ledgerAuthExpired: status === 401,
        ledgerCanRetry: status !== 403,
        ledgerEmptyText: '',
        ledgerChannel: channel,
        ledgerChannelText: channelLabel(channel),
      })
      if (status === 403) {
        wx.showToast({ title: '无权限查看三违台账', icon: 'none', duration: 2600 })
      } else if (status === 401) {
        wx.showToast({ title: '登录态已失效，请重新登录', icon: 'none', duration: 2600 })
      }
    } catch (_e) {
      this.setData({
        ledgerLoading: false,
        ledgerLoadingMore: false,
        ledgerError: '网络异常，请检查网络后重试',
        ledgerCanRetry: true,
      })
    }
  },

  retryLedger() {
    if (this.data.ledgerForbidden) return
    this.loadLedger(true)
  },

  onLoadMore() {
    if (this.data.tab !== 'ledger' || !this.data.ledgerHasMore || this.data.ledgerLoading || this.data.ledgerLoadingMore) return
    this.loadLedger(false)
  },

  onReachBottom() {
    if (this.data.tab !== 'ledger' || !this.data.ledgerHasMore || this.data.ledgerLoading || this.data.ledgerLoadingMore) return
    this.loadLedger(false)
  },

  onStatusFilter(e: any) {
    const key = String(e.currentTarget.dataset.key || '')
    if (!STATUS_TABS.some((t) => t.key === key) || key === this.data.reviewStatus) return
    this.setData({ reviewStatus: key })
    this.loadLedger(true)
  },

  onFromDateChange(e: any) {
    const value = String((e && e.detail && e.detail.value) || '')
    if (value === this.data.fromDate) return
    this.setData({ fromDate: value })
    this.loadLedger(true)
  },

  onToDateChange(e: any) {
    const value = String((e && e.detail && e.detail.value) || '')
    if (value === this.data.toDate) return
    this.setData({ toDate: value })
    this.loadLedger(true)
  },

  clearDateFilter() {
    if (!this.data.fromDate && !this.data.toDate) return
    this.setData({ fromDate: '', toDate: '' })
    this.loadLedger(true)
  },

  // ---------- 三违详情弹层（点击列表行触发 GET /three-violations/:id） ----------
  async openDetail(e: any) {
    const id = String(e.currentTarget.dataset.id || '')
    const row = this.data.ledgerItems.filter((it) => it.id === id)[0]
    this.setData({
      detailVisible: true,
      detailLoading: true,
      detailError: '',
      detailStatusCode: 0,
      detailCanRetry: false,
      detailId: id,
      detailRows: [],
    })
    if (!row || !row.rawId) {
      this.setData({
        detailLoading: false,
        detailError: '该记录无 v1 详情编号（非 v1 台账记录），不调用详情接口',
        detailStatusCode: 400,
        detailCanRetry: false,
      })
      return
    }
    const { res } = await loadThreeViolationDetailPage(row.rawId)
    const body = (res && res.data) || {}
    if (res && res.status === 200 && body.success && body.detail) {
      this.setData({
        detailLoading: false,
        detailError: '',
        detailStatusCode: 200,
        detailCanRetry: false,
        detailRows: toDetailRows(body.detail),
      })
      return
    }
    const status = Number(res && res.status) || 0
    this.setData({
      detailLoading: false,
      detailError: detailErrorText(status, body),
      detailStatusCode: status,
      detailCanRetry: status !== 401 && status !== 403 && status !== 404,
      detailRows: [],
    })
  },

  retryDetail() {
    if (!this.data.detailId || !this.data.detailCanRetry) return
    this.openDetail({ currentTarget: { dataset: { id: this.data.detailId } } })
  },

  closeDetail() {
    this.setData({ detailVisible: false, detailLoading: false, detailError: '', detailRows: [] })
  },

  noop() {},
})
