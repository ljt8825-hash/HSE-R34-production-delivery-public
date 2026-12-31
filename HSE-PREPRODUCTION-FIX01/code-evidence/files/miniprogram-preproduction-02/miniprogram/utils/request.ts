/**
 * 统一请求封装：
 * - 自动将旧 `/api/mobile/*` 业务路径映射至 `/api/mobile/v1/*`
 * - 自动带 Session Token，401 统一回登录页
 * - 照片上传/下载统一走 `/api/mobile/v1/attachments`，兼容已迁移的历史飞书 file_token
 */
import { buildApiUrl, assertDownloadUrlAllowed } from './config'
import { getSession, clearSession } from './session'

export interface ApiResponse<T = any> {
  status: number
  data: T
}

export interface RequestOptions {
  method?: 'GET' | 'POST'
  data?: any
  /** 默认 true；登录等公开接口传 false */
  auth?: boolean
  timeout?: number
}

let redirecting = false

/** 将原始小程序页面沿用下来的旧路径收敛到候选 Express 统一 API。 */
export function toUnifiedApiPath(path: string): string {
  if (path.startsWith('/api/mobile/v1/')) return path
  if (path === '/api/mobile/auth/login') return path
  if (path === '/api/mobile/auth/password') return '/api/mobile/v1/account/password'
  if (path.startsWith('/api/mobile/')) {
    return '/api/mobile/v1/' + path.slice('/api/mobile/'.length)
  }
  return path
}

function handleUnauthorized(): void {
  clearSession()
  if (redirecting) return
  const pages = getCurrentPages()
  const current = pages.length ? pages[pages.length - 1].route : ''
  if (current === 'pages/login/login') return
  redirecting = true
  wx.reLaunch({
    url: '/pages/login/login',
    complete: () => {
      redirecting = false
    },
  })
}

export function request<T = any>(path: string, options?: RequestOptions): Promise<ApiResponse<T>> {
  const opt = options || {}
  const session = getSession()
  const header: Record<string, string> = { 'Content-Type': 'application/json' }
  if (opt.auth !== false && session) header.Authorization = 'Bearer ' + session.token

  return new Promise<ApiResponse<T>>((resolve, reject) => {
    wx.request({
      url: buildApiUrl(toUnifiedApiPath(path)),
      method: opt.method || 'GET',
      data: opt.data,
      header,
      timeout: opt.timeout || 25000,
      success: (res) => {
        if (res.statusCode === 401 && opt.auth !== false) handleUnauthorized()
        let body: any = res.data
        // 旧页面按顶层字段读取（items/records/todos/pending/grids 等）；v1 统一封装在 data。
        // 仅对旧路径做顶层展开，保留 data 原字段以兼容两种消费方式。
        const isLegacyPath = path.startsWith('/api/mobile/') && !path.startsWith('/api/mobile/v1/')
        if (
          isLegacyPath &&
          body && typeof body === 'object' &&
          body.data && typeof body.data === 'object' && !Array.isArray(body.data)
        ) {
          body = Object.assign({}, body, body.data)
        }
        resolve({ status: res.statusCode, data: body as T })
      },
      fail: (err) => reject(err),
    })
  })
}

/** 上传单张照片 → PG 附件 ID（提交巡查/隐患时随 photo_tokens 落库）。 */
export function uploadPhoto(filePath: string): Promise<string> {
  const session = getSession()
  return new Promise<string>((resolve, reject) => {
    wx.uploadFile({
      url: buildApiUrl('/api/mobile/v1/attachments'),
      filePath,
      name: 'file',
      header: session ? { Authorization: 'Bearer ' + session.token } : {},
      timeout: 60000,
      success: (res) => {
        if (res.statusCode === 401) {
          handleUnauthorized()
          reject(new Error('登录态已失效'))
          return
        }
        let body: any = {}
        try {
          body = JSON.parse(res.data)
        } catch (e) {
          body = {}
        }
        const data = body && body.data ? body.data : {}
        if ((res.statusCode === 200 || res.statusCode === 201) && body.success && data.attachmentId) {
          resolve(String(data.attachmentId))
        } else {
          reject(new Error(body.message || '照片上传失败'))
        }
      },
      fail: () => reject(new Error('照片上传失败，请检查网络')),
    })
  })
}

function isNumericAttachmentId(token: string): boolean {
  return /^[1-9][0-9]{0,18}$/.test(token)
}

/**
 * 获取附件临时签名地址。
 * - 新上传附件：整数 biz_attachments.id
 * - 历史记录：飞书 file_token → `/legacy/:token/url`，由服务端映射到已迁移附件
 */
async function resolvePhotoUrl(token: string): Promise<string> {
  if (/^https?:\/\//i.test(token)) return assertDownloadUrlAllowed(token)
  const endpoint = isNumericAttachmentId(token)
    ? '/api/mobile/v1/attachments/' + encodeURIComponent(token) + '/url'
    : '/api/mobile/v1/attachments/legacy/' + encodeURIComponent(token) + '/url'
  const res = await request<any>(endpoint)
  const body = res.data || {}
  const url = body.success && body.data ? body.data.url : ''
  if (res.status !== 200 || !url) {
    throw new Error(body.message || '图片加载失败')
  }
  return assertDownloadUrlAllowed(String(url))
}

/** 下载照片到本地临时文件；签名 URL 不携带 Authorization，避免向对象存储泄露登录态。 */
export async function downloadPhoto(fileToken: string): Promise<string> {
  const token = String(fileToken || '').trim()
  if (!token) return Promise.reject(new Error('图片凭证为空'))
  let signedUrl = ''
  try {
    signedUrl = await resolvePhotoUrl(token)
  } catch (e: any) {
    return Promise.reject(new Error((e && e.message) || '图片加载失败'))
  }
  return new Promise<string>((resolve, reject) => {
    wx.downloadFile({
      url: signedUrl,
      timeout: 30000,
      success: (res) => {
        if (res.statusCode === 200 && res.tempFilePath) resolve(res.tempFilePath)
        else reject(new Error('图片加载失败'))
      },
      fail: () => reject(new Error('图片加载失败')),
    })
  })
}
