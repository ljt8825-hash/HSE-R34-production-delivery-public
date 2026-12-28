import { requireSession, getSession } from '../../utils/session'
import { loadCheckDraft, clearCheckDraft, saveCheckDraft, nowLocalInspectTime, CheckPerson } from '../../utils/checkDraft'
import { getFormIdempotencyKey, rotateFormIdempotencyKey, clearFormIdempotencyKey } from '../../utils/idempotency'
import { submitPatrolV1, uploadAttachmentIdsV1 } from '../../api/r05BusinessWrite'
import { addPending } from '../../utils/pendingRectify'

let confirmSubmitInFlight = false

Page({
  data: {
    photos: [] as { path: string; token: string }[],
    violation: '',
    person: null as CheckPerson | null,
    grid: '',
    townshipCode: '',
    submitting: false,
    submitError: '',
    submitConflict: false,
  },

  onShow() {
    if (!requireSession()) return
    const draft = loadCheckDraft()
    if (!draft.violation || !draft.person) {
      wx.showToast({ title: '流程已失效，请重新巡查', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    this.setData({
      photos: draft.photos,
      violation: draft.violation,
      person: draft.person,
      grid: draft.grid,
    })
  },

  onCall() {
    const person = this.data.person
    const tel = String((person && person.tel) || '').replace(/[^\d]/g, '')
    if (!tel) {
      wx.showToast({ title: '该人员未登记电话', icon: 'none' })
      return
    }
    wx.makePhoneCall({ phoneNumber: tel })
  },

  async submit(later: boolean) {
    if (this.data.submitting || confirmSubmitInFlight) return
    const session = getSession()
    if (!session) return
    let draft = loadCheckDraft()
    const person = draft.person
    if (!person) return

    confirmSubmitInFlight = true
    const scope = 'patrol:' + draft.startedAt
    const clientRequestId = draft.clientRequestId || getFormIdempotencyKey(scope)
    draft = saveCheckDraft({ clientRequestId })
    this.setData({ submitting: true, submitError: '', submitConflict: false })
    wx.showLoading({ title: later ? '保存中' : '提交中', mask: true })

    try {
      const photoPaths = draft.photos.map((p) => p.path).filter(Boolean)
      let attachmentIds: string[] = []
      if (photoPaths.length) {
        const up = await uploadAttachmentIdsV1(photoPaths, 'scene', undefined, draft.uploadedPhotos)
        saveCheckDraft({ uploadedPhotos: up.uploadedMap, attachmentIds: up.attachmentIds })
        if (!up.ok) {
          this.setData({
            submitError: up.failedMessage || '照片上传失败，草稿已保留',
            submitConflict: !!(up.classified && up.classified.isIdempotencyConflict),
          })
          wx.showToast({ title: '照片上传失败，草稿已保留', icon: 'none', duration: 2600 })
          return
        }
        attachmentIds = up.attachmentIds
      }

      const desc = draft.violation + '（' + person.name + (person.team ? '·' + person.team : '') + '）'
      // R07 WP-C：仅透传显式 townshipCode；不按部门/网格文字推断，不填充「未指定乡镇」；空值提交层省略字段由服务端权威映射裁决。
      const rawTownshipCode = String(this.data.townshipCode || draft.townshipCode || '').trim().slice(0, 64)
      const townshipCode = rawTownshipCode === '未指定乡镇' ? '' : rawTownshipCode
      const inspectRaw = String(draft.inspectionTime || nowLocalInspectTime())
      const inspectMs = Date.parse(inspectRaw.replace(' ', 'T'))
      const inspectedAt = Number.isFinite(inspectMs) ? new Date(inspectMs).toISOString() : new Date().toISOString()

      const res = await submitPatrolV1({
        clientRequestId,
        inspectedAt,
        townshipCode,
        content: '三违：' + desc,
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

      const recordId = String(res.id || '')
      if (!recordId) {
        this.setData({ submitError: '服务端未返回记录编号，草稿已保留，请到台账核实后再处理' })
        wx.showToast({ title: '未取得记录编号，请到台账查看', icon: 'none' })
        return
      }

      clearFormIdempotencyKey(scope)
      if (later) {
        addPending({
          recordId,
          violation: draft.violation,
          personName: person.name,
          grid: draft.grid,
          time: draft.inspectionTime,
        })
        clearCheckDraft()
        wx.redirectTo({
          url: '/pages/done/done?title=' + encodeURIComponent('记录已保存') + '&id=' + encodeURIComponent(recordId) + '&later=1',
        })
        return
      }

      clearCheckDraft()
      wx.redirectTo({
        url: '/pages/rectify/rectify?rid=' + encodeURIComponent(recordId) + '&src=self&from=' + encodeURIComponent(draft.violation),
      })
    } catch (_e) {
      this.setData({ submitError: '提交异常中断，草稿与提交标识已保留', submitConflict: false })
      wx.showToast({ title: '提交异常，草稿已保留', icon: 'none' })
    } finally {
      confirmSubmitInFlight = false
      wx.hideLoading()
      this.setData({ submitting: false })
    }
  },

  restartPatrolDraft() {
    const draft = loadCheckDraft()
    const scope = 'patrol:' + draft.startedAt
    const next = rotateFormIdempotencyKey(scope)
    saveCheckDraft({ clientRequestId: next })
    this.setData({ submitError: '', submitConflict: false })
    wx.showToast({ title: '已生成新的提交标识，可重新提交', icon: 'none' })
  },

  onNow() {
    this.submit(false)
  },

  onLater() {
    this.submit(true)
  },
})
