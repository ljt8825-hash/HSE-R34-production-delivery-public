/**
 * 小程序 HSE-PREPRODUCTION-FIX01 运行配置（环境隔离，fail-closed）。
 *
 * 规则：
 * - 默认构建为 local，只允许回环或 RFC1918 私网地址；默认不包含生产域名；
 * - preproduction 默认使用独立隔离地址，同样禁止公网/生产地址；体验版(trial)仅允许 preproduction；
 * - production 地址没有默认值，只能通过发布构建显式注入 __HSE_MP_BUILD_CONFIG__
 *   （env='production'、productionEnabled=true、productionApiBase='https://...'）；
 * - 普通开发构建未注入生产配置，且即使误注入 production 配置，develop/trial 运行时也会拒绝；
 * - 配置缺失、环境未知、基址为空或格式非法时模块加载即抛错，绝不回退到生产地址。
 */
export type MpApiEnv = 'local' | 'preproduction' | 'production'

export interface MpBuildConfig {
  env: MpApiEnv
  productionEnabled: boolean
  localApiBase: string
  preproductionApiBase: string
  productionApiBase?: string
}

export interface MpRuntimeInfo {
  envVersion?: string
}

export const MP_DEFAULT_BUILD_CONFIG: MpBuildConfig = {
  env: 'local',
  productionEnabled: false,
  localApiBase: 'http://127.0.0.1:3100',
  preproductionApiBase: 'http://127.0.0.1:3101',
}

const ALLOWED_ENVS: MpApiEnv[] = ['local', 'preproduction', 'production']
const ALLOWED_RUNTIME_BY_ENV: Record<MpApiEnv, string[]> = {
  local: ['develop'],
  preproduction: ['develop', 'trial'],
  production: ['release'],
}

export class MpApiConfigError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'MpApiConfigError'
    this.code = code
  }
}

function isPrivateHost(host: string): boolean {
  const h = String(host || '').toLowerCase()
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]') return true
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  if (!m) return false
  const a = Number(m[1])
  const b = Number(m[2])
  if (a > 255 || b > 255 || Number(m[3]) > 255 || Number(m[4]) > 255) return false
  if (a === 127 || a === 10) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  return false
}

interface ParsedBase {
  scheme: string
  host: string
  port: string
}

function parseBaseUrl(raw: string, code: string): ParsedBase {
  const base = String(raw || '').trim()
  if (!base) throw new MpApiConfigError(code, 'API 基址缺失，拒绝启动（fail-closed）')
  if (/[\s?#]/.test(base) || base.includes('@') || base.includes('\\')) {
    throw new MpApiConfigError(code, 'API 基址不允许包含空白、路径、查询串、片段或用户信息')
  }
  const m = /^(https?):\/\/([^/:]+)(?::(\d{1,5}))?\/?$/.exec(base)
  if (!m) throw new MpApiConfigError(code, 'API 基址格式非法，必须是 scheme://host[:port]')
  const port = m[3] || ''
  if (port && (Number(port) < 1 || Number(port) > 65535)) {
    throw new MpApiConfigError(code, 'API 基址端口非法')
  }
  return { scheme: m[1].toLowerCase(), host: m[2].toLowerCase(), port }
}

/** 解析并校验当前构建环境 API 基址；任一异常均抛错（fail-closed）。 */
export function resolveApiBaseForConfig(
  config: MpBuildConfig | null | undefined,
  runtime: MpRuntimeInfo | null | undefined,
): string {
  if (!config || typeof config !== 'object') {
    throw new MpApiConfigError('MP_API_CONFIG_MISSING', '缺少 API 环境配置，拒绝启动')
  }
  const env = config.env as MpApiEnv
  if (!ALLOWED_ENVS.includes(env)) {
    throw new MpApiConfigError('MP_API_ENV_UNKNOWN', 'API 环境必须是 local / preproduction / production 之一')
  }
  const runtimeVersion = runtime && typeof runtime.envVersion === 'string' ? runtime.envVersion.trim() : ''
  if (!runtimeVersion) {
    throw new MpApiConfigError('MP_API_RUNTIME_ENV_UNKNOWN', '无法读取小程序运行时环境（envVersion），拒绝启动')
  }
  if (!ALLOWED_RUNTIME_BY_ENV[env].includes(runtimeVersion)) {
    throw new MpApiConfigError(
      'MP_API_ENV_MISMATCH',
      `构建环境 ${env} 与运行时环境 ${runtimeVersion} 不匹配，拒绝启动`,
    )
  }

  if (env === 'production') {
    if (config.productionEnabled !== true) {
      throw new MpApiConfigError('MP_API_PRODUCTION_NOT_ENABLED', '生产构建未显式开启 productionEnabled，拒绝启动')
    }
    const parsed = parseBaseUrl(String(config.productionApiBase || ''), 'MP_API_PRODUCTION_BASE_MISSING')
    if (parsed.scheme !== 'https') {
      throw new MpApiConfigError('MP_API_PRODUCTION_HTTPS_REQUIRED', '生产环境 API 必须使用 HTTPS')
    }
    if (parsed.port && parsed.port !== '443') {
      throw new MpApiConfigError('MP_API_PRODUCTION_PORT_INVALID', '生产环境 API 不允许非标准端口')
    }
    if (isPrivateHost(parsed.host)) {
      throw new MpApiConfigError('MP_API_PRODUCTION_PUBLIC_REQUIRED', '生产环境 API 必须使用公网主机')
    }
    return `${parsed.scheme}://${parsed.host}${parsed.port ? ':' + parsed.port : ''}`
  }

  const rawBase = env === 'local' ? config.localApiBase : config.preproductionApiBase
  const parsed = parseBaseUrl(rawBase, 'MP_API_BASE_MISSING')
  if (!isPrivateHost(parsed.host)) {
    throw new MpApiConfigError('MP_API_PRIVATE_HOST_REQUIRED', `${env} 环境仅允许回环或 RFC1918 私网地址，禁止生产/公网地址`)
  }
  return `${parsed.scheme}://${parsed.host}${parsed.port ? ':' + parsed.port : ''}`
}

function readRuntimeInfo(): MpRuntimeInfo | null {
  try {
    if (typeof wx === 'undefined' || !wx || typeof (wx as any).getAccountInfoSync !== 'function') return null
    const info = (wx as any).getAccountInfoSync()
    const envVersion = info && info.miniProgram && info.miniProgram.envVersion
    if (typeof envVersion !== 'string' || !envVersion.trim()) return null
    return { envVersion: envVersion.trim() }
  } catch (_err) {
    return null
  }
}

declare const __HSE_MP_BUILD_CONFIG__: MpBuildConfig | undefined

/** 仅发布构建通过编译期 define 显式注入；普通开发构建不会加载生产配置。 */
function readInjectedConfig(): Partial<MpBuildConfig> | undefined {
  try {
    if (typeof __HSE_MP_BUILD_CONFIG__ !== 'undefined' && __HSE_MP_BUILD_CONFIG__) {
      return __HSE_MP_BUILD_CONFIG__
    }
  } catch (_err) {
    // 未注入时访问声明标识符会抛 ReferenceError，按未配置处理
  }
  return undefined
}

export const MP_BUILD_CONFIG: MpBuildConfig = Object.assign(
  {},
  MP_DEFAULT_BUILD_CONFIG,
  readInjectedConfig() || {},
)

export const MP_API_ENV: MpApiEnv = MP_BUILD_CONFIG.env

/** 当前构建解析出的唯一 API 基址；配置异常会在模块加载时抛错，请求无法发出。 */
export const API_BASE: string = resolveApiBaseForConfig(MP_BUILD_CONFIG, readRuntimeInfo())

export function getApiHost(): string {
  const m = /^https?:\/\/([^/:]+)/.exec(API_BASE)
  return m ? m[1] : ''
}

export function getApiDisplayLabel(): string {
  return `${MP_API_ENV} · ${getApiHost()}`
}

/** 所有站内 API 路径统一经此拼接；拒绝绝对 URL、协议相对、路径穿越和空白字符。 */
export function buildApiUrl(apiPath: string): string {
  const p = String(apiPath || '').trim()
  if (!p || p.charAt(0) !== '/' || p.indexOf('//') === 0) {
    throw new MpApiConfigError('MP_API_PATH_INVALID', 'API 路径必须是以 / 开头的站内路径')
  }
  if (p.indexOf('://') >= 0 || p.indexOf('\\') >= 0 || /[\u0000-\u001f\s]/.test(p)) {
    throw new MpApiConfigError('MP_API_PATH_INVALID', 'API 路径禁止绝对地址、反斜杠或空白字符')
  }
  const pure = p.split('?')[0].split('#')[0]
  if (!pure.startsWith('/api/')) {
    throw new MpApiConfigError('MP_API_PATH_INVALID', 'API 路径必须以 /api/ 开头')
  }
  if (pure.split('/').some((seg) => seg === '..' || seg === '.' || seg.toLowerCase() === '%2e%2e')) {
    throw new MpApiConfigError('MP_API_PATH_INVALID', 'API 路径禁止路径穿越')
  }
  return API_BASE + p
}

/** 校验后端返回的附件短时下载 URL，防止本地/预演环境被引导到生产或公网地址。 */
export function assertDownloadUrlAllowed(rawUrl: string): string {
  const u = String(rawUrl || '').trim()
  if (!u || /[\u0000-\u001f\s]/.test(u) || u.includes('\\')) {
    throw new MpApiConfigError('MP_DOWNLOAD_URL_INVALID', '附件下载地址非法')
  }
  const m = /^(https?):\/\/([^/?#]+)/.exec(u)
  if (!m) throw new MpApiConfigError('MP_DOWNLOAD_URL_INVALID', '附件下载地址必须为 http/https')
  const authority = m[2]
  if (authority.includes('@')) throw new MpApiConfigError('MP_DOWNLOAD_URL_INVALID', '附件下载地址禁止包含用户信息')
  const hostPort = authority.match(/^(\[[^\]]+\]|[^:]+)(?::(\d{1,5}))?$/)
  if (!hostPort) throw new MpApiConfigError('MP_DOWNLOAD_URL_INVALID', '附件下载地址主机非法')
  const host = hostPort[1].toLowerCase()
  const scheme = m[1].toLowerCase()
  if (MP_API_ENV === 'production') {
    if (scheme !== 'https' || isPrivateHost(host) || host === 'localhost' || host === '::1' || host === '[::1]') {
      throw new MpApiConfigError('MP_DOWNLOAD_URL_FORBIDDEN', '生产环境附件下载地址必须为公网 HTTPS')
    }
    return u
  }
  if (!isPrivateHost(host)) {
    throw new MpApiConfigError('MP_DOWNLOAD_URL_FORBIDDEN', `${MP_API_ENV} 环境禁止访问公网下载地址`)
  }
  return u
}

export const APP_VERSION = '1.0.0'

/** 本地/测试联调可填 `mock:<openid>`；正式发布必须为空。 */
export const WECHAT_MOCK_LOGIN_CODE = ''

/** 巡查照片最多上传张数（与后端校验一致） */
export const MAX_PHOTOS = 3
