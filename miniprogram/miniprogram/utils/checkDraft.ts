/** 巡查流程草稿（拍照 → 三违行为 → 选人 → 确认），跨页面传递同一份状态。 */

export interface CheckPhoto {
  path: string
  token: string
}

export interface CheckPerson {
  id: string
  name: string
  job: string
  team: string
  area: string
  tel: string
  sex: string
  age: string
  grade: string
}

export interface CheckDraft {
  photos: CheckPhoto[]
  grid: string
  inspectionTime: string
  violation: string
  person: CheckPerson | null
  problemType: string
  description: string
  startedAt: number
  /** R05 统一底座幂等提交标识：草稿生命周期内固定，重试沿用，仅 2xx 或用户显式重开新单时更换 */
  clientRequestId?: string
  townshipCode?: string
  attachmentIds?: string[]
  /** 已上传到 v1 暂存区的本地路径 → attachmentId 映射，避免超时重试重复上传 */
  uploadedPhotos?: { path: string; attachmentId: string }[]
}

const KEY = 'hse_mp_check_draft'

export function nowLocalInspectTime(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
}

export function emptyDraft(): CheckDraft {
  return {
    photos: [],
    grid: '',
    inspectionTime: nowLocalInspectTime(),
    violation: '',
    person: null,
    problemType: '',
    description: '',
    startedAt: Date.now(),
  }
}

export function loadCheckDraft(): CheckDraft {
  const raw = wx.getStorageSync(KEY)
  if (!raw || typeof raw !== 'object') return emptyDraft()
  const d = raw as CheckDraft
  return {
    photos: Array.isArray(d.photos) ? d.photos : [],
    grid: String(d.grid || ''),
    inspectionTime: String(d.inspectionTime || nowLocalInspectTime()),
    violation: String(d.violation || ''),
    person: d.person || null,
    problemType: String(d.problemType || ''),
    description: String(d.description || ''),
    startedAt: Number(d.startedAt) || Date.now(),
    clientRequestId: typeof d.clientRequestId === 'string' && d.clientRequestId ? d.clientRequestId : undefined,
    townshipCode: typeof d.townshipCode === 'string' && d.townshipCode ? d.townshipCode : undefined,
    attachmentIds: Array.isArray(d.attachmentIds) ? d.attachmentIds.map(String) : undefined,
    uploadedPhotos: Array.isArray(d.uploadedPhotos)
      ? d.uploadedPhotos
          .filter((x) => x && typeof x.path === 'string' && typeof x.attachmentId === 'string')
          .map((x) => ({ path: x.path, attachmentId: x.attachmentId }))
      : undefined,
  }
}

export function saveCheckDraft(patch: Partial<CheckDraft>): CheckDraft {
  const next = Object.assign(loadCheckDraft(), patch)
  wx.setStorageSync(KEY, next)
  return next
}

export function clearCheckDraft(): void {
  wx.removeStorageSync(KEY)
}

export function newClientRequestId(): string {
  return 'mp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}
