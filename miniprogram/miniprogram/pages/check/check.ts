import { apiGet } from '../../utils/api'
import { requireSession } from '../../utils/session'
import { loadCheckDraft, saveCheckDraft, clearCheckDraft, nowLocalInspectTime, CheckPhoto } from '../../utils/checkDraft'
import { getFormIdempotencyKey, rotateFormIdempotencyKey, clearFormIdempotencyKey } from '../../utils/idempotency'
import { submitPatrolV1, uploadAttachmentIdsV1 } from '../../api/r05BusinessWrite'

let submitPatrolInFlight = false

function toIsoTime(localText: string): string {
  const raw = String(localText || '').trim()
  if (raw) {
    const ms = Date.parse(raw.replace(' ', 'T'))
    if (Number.isFinite(ms)) return new Date(ms).toISOString()
  }
  return new Date().toISOString()
}

// R07 WP-C：仅透传显式 townshipCode；禁止按部门文字/网格文字推断，也禁止默认「未指定乡镇」伪造值。
// 未显式提供时返回空串（提交层将省略该字段），由服务端 R04 权威映射裁决归属。
function resolveTownshipCode(explicit: string): string {
  const cand = String(explicit || '').trim().slice(0, 64)
  return cand === '未指定乡镇' ? '' : cand
}

interface PatrolMeta {
  success?: boolean
  message?: string
  grid_resolved?: string
  grid_mode?: string
  grids?: string[]
  problem_types?: string[]
  violation_types?: string[]
}

Page({
  data: {
    step: 1,
    photos: [] as CheckPhoto[],
    problemTypes: [] as string[],
    problemIndex: 0,
    description: '',
    showPatrolForm: false,
    metaReady: false,
    metaMessage: '',
    grid: '',
    townshipCode: '',
    submitting: false,
    submitStage: '',
    submitError: '',
    submitConflict: false,
    myPending: 0,
    dispatchPending: 0,
    isDispatchRole: false,
    role: '',
  },

  onShow() {
    const session = requireSession()
    if (!session) return
    const role = String(session.employee.role || '')
    const draft = loadCheckDraft()
    this.setData({
      role,
      isDispatchRole: role === '公司管理' || role === '经理',
      photos: draft.photos,
      description: draft.description,
      problemIndex: 0,
    })
    this.loadMeta()
    this.loadBadges()
  },

  async loadMeta() {
    const res = await apiGet<PatrolMeta>('/api/mobile/patrol/meta')
    if (!res.ok) {
      this.setData({ metaReady: false, metaMessage: res.message || '巡查信息加载失败' })
      return
    }
    const body = res.body || {}
    const grids: string[] = Array.isArray(body.grids) ? body.grids : []
    const grid = String(grids[0] || '')
    const problemTypes: string[] = Array.isArray(body.problem_types) ? body.problem_types : []
    this.setData({
      metaReady: true,
      metaMessage: String(body.message || ''),
      grid,
      problemTypes,
      problemIndex: 0,
    })
    saveCheckDraft({ grid })
  },

  async loadBadges() {
    const res = await apiGet<any>('/api/mobile/summary')
    if (!res.ok) return
    this.setData({
      myPending: Number(res.body.pending) || 0,
      dispatchPending: Number(res.body.dispatch_pending) || 0,
    })
  },

  onPhotos(e: any) {
    const photos = (e.detail && e.detail.photos) || []
    this.setData({ photos })
    saveCheckDraft({ photos })
  },

  toClassify() {
    if (!this.data.metaReady) {
      wx.showToast({ title: this.data.metaMessage || '暂不可巡查', icon: 'none' })
      return
    }
    this.setData({ step: 2 })
  },

  backToPhoto() {
    this.setData({ step: 1, showPatrolForm: false })
  },

  showPatrol() {
    this.setData({ showPatrolForm: true })
  },

  startVio() {
    saveCheckDraft({
      photos: this.data.photos,
      grid: this.data.grid,
      inspectionTime: nowLocalInspectTime(),
      violation: '',
      person: null,
      problemType: '',
      description: '',
    })
    wx.navigateTo({ url: '/pages/vio/vio?mode=pick' })
  },

  onProblem(e: any) {
    this.setData({ problemIndex: Number(e.detail.value) || 0 })
  },

  onDesc(e: any) {
    this.setData({ description: e.detail.value })
  },

  async submitPatrol() {
    if (this.data.submitting || submitPatrolInFlight) return
    submitPatrolInFlight = true
    saveCheckDraft({ photos: this.data.photos, description: this.data.description })
    let draft = loadCheckDraft()
    const scope = 'patrol:' + draft.startedAt
    const clientRequestId = draft.clientRequestId || getFormIdempotencyKey(scope)
    draft = saveCheckDraft({ clientRequestId })

    this.setData({ submitting: true, submitStage: '准备提交…', submitError: '', submitConflict: false })
    wx.showLoading({ title: '正在提交', mask: true })

    try {
      const problemTypes = this.data.problemTypes
      const problemType = String(problemTypes[this.data.problemIndex] || draft.problemType || '其他')
      const photos = this.data.photos.length ? this.data.photos : draft.photos
      const photoPaths = photos.map((p) => p.path).filter(Boolean)

      let attachmentIds: string[] = []
      if (photoPaths.length) {
        this.setData({ submitStage: '上传附件 0/' + photoPaths.length })
        const up = await uploadAttachmentIdsV1(
          photoPaths,
          'scene',
          (done, total) => this.setData({ submitStage: '上传附件 ' + done + '/' + total }),
          draft.uploadedPhotos,
        )
        saveCheckDraft({ uploadedPhotos: up.uploadedMap, attachmentIds: up.attachmentIds })
        if (!up.ok) {
          const msg = up.failedMessage || '附件上传失败，草稿已保留'
          this.setData({
            submitError: msg,
            submitConflict: !!(up.classified && up.classified.isIdempotencyConflict),
          })
          wx.showToast({ title: '附件上传失败，草稿已保留', icon: 'none', duration: 2600 })
          return
        }
        attachmentIds = up.attachmentIds
      }

      this.setData({ submitStage: '提交巡查记录…' })
      const desc = String(this.data.description || draft.description || '').trim()
      const content = '巡查结果：' + (problemType || '无异常') + (desc ? '；' + desc : '')
      const res = await submitPatrolV1({
        clientRequestId,
        inspectedAt: toIsoTime(draft.inspectionTime || nowLocalInspectTime()),
        townshipCode: resolveTownshipCode(String(this.data.townshipCode || draft.townshipCode || '')),
        content,
        attachmentIds,
      })

      if (!res.ok) {
        this.setData({
          submitError: res.message || '提交失败，草稿已保留',
          submitConflict: res.classified.isIdempotencyConflict,
        })
        wx.showToast({ title: (res.message || '提交失败').slice(0, 26), icon: 'none', duration: 2800 })
        return
      }

      clearFormIdempotencyKey(scope)
      clearCheckDraft()
      const recordId = String(res.id || res.batchNo || '')
      this.setData({
        step: 1,
        photos: [],
        showPatrolForm: false,
        description: '',
        submitError: '',
        submitStage: '',
        submitConflict: false,
      })
      wx.navigateTo({
        url:
          '/pages/done/done?title=' +
          encodeURIComponent(res.deduplicated || res.idempotentReplay ? '巡查已提交（去重）' : '巡查已提交') +
          '&id=' +
          encodeURIComponent(recordId),
      })
    } catch (_e) {
      this.setData({ submitError: '提交异常中断，草稿与提交标识已保留，请重试', submitConflict: false })
      wx.showToast({ title: '提交异常，草稿已保留', icon: 'none' })
    } finally {
      submitPatrolInFlight = false
      wx.hideLoading()
      this.setData({ submitting: false })
    }
  },

  restartPatrolDraft() {
    const draft = loadCheckDraft()
    const scope = 'patrol:' + draft.startedAt
    const next = rotateFormIdempotencyKey(scope)
    saveCheckDraft({ clientRequestId: next })
    this.setData({ submitError: '', submitConflict: false, submitStage: '' })
    wx.showToast({ title: '已生成新的提交标识，可重新提交', icon: 'none' })
  },

  goRectifyList() {
    wx.setStorageSync('hse_mp_records_tab', 'rectify')
    wx.switchTab({ url: '/pages/records/records' })
  },

  goDispatchList() {
    wx.setStorageSync('hse_mp_records_tab', 'dispatch')
    wx.switchTab({ url: '/pages/records/records' })
  },
})
