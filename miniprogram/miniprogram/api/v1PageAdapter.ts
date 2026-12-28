/**
 * HSE-R04-P02 WP-G：D 盘旧通道 → R04 v1 逐页面适配层（仓库副本，不触碰 D 盘）
 *
 * 旧通道盘点来源：D:\WeChatProjects\miniprogram-1 只读扫描（36 个 /api/mobile/* 端点，2026-12-24 实测）。
 * 每项适配声明 status：
 *   READY            —— 后端 v1 真实可用，可直接切换
 *   REPOSITORY_READY —— P03 已实现真实 Repository（隔离测试库验证），但正式路由未挂载（等 WP-H/集成开放）
 *   BLOCKED_GATE     —— 被 C-03~C-07 业务规则阻断（等裁决）或 Repository 仍缺
 *   NO_CONTRACT      —— 旧通道独有语义，v1 无对应，需产品裁决归属
 */
import { ApiResult } from '../utils/api'
import { createInspection, listInspections, createHazard, listHazards, transitionHazard, listActivities, submitActivity, batchSubmitActivities, reviewActivity, listInductions, getMyEducationStatus, getHomeAggregate, getProfile, uploadV1Attachment } from './mobileV1Domains'
import { submitThreeViolation, listThreeViolations } from './mobileV1ThreeViolations'

export type AdapterStatus = 'READY' | 'REPOSITORY_READY' | 'BLOCKED_GATE' | 'NO_CONTRACT'

export interface PageEndpointMapping {
  legacyPath: string
  pages: string[]
  v1: ((ctx?: any) => Promise<ApiResult<any>>) | null
  status: AdapterStatus
  blockedBy?: 'C-03' | 'C-04' | 'C-05' | 'C-06' | 'C-07' | 'REPOSITORY' | 'ROUTE_NOT_MOUNTED' | 'PRODUCT_DECISION'
}

/** 兼容层：旧调用方传入旧参数形状，适配层转译为 v1 调用；BLOCKED 项返回受控错误，不静默降级 */
export function blockedResult(blockedBy: string): ApiResult<any> {
  return { ok: false, status: 403, body: null, errorCode: `RULE_PENDING_${blockedBy}`, message: `后端接口被业务规则阻断（${blockedBy} 未批准）` }
}

/** 逐页面/逐端点映射（D 盘 36 端点全量登记，与 R04-MINIPROGRAM-PAGE-MAPPING 清单同源） */
export const PAGE_API_MAPPING: PageEndpointMapping[] = [
  // ---- READY：后端 v1 真实可用 ----
  { legacyPath: '/api/mobile/auth/login', pages: ['login'], v1: null, status: 'READY' }, // 认证域走既有 mobileV1.ts（T0A 状态机）
  { legacyPath: '/api/mobile/auth/password', pages: ['password'], v1: null, status: 'READY' }, // 改密走既有认证通道
  { legacyPath: '/api/mobile/patrol/attach', pages: ['detail', 'rectify'], v1: null, status: 'READY' }, // 附件走既有 /attachments（R03）
  // ---- BLOCKED_GATE：v1 契约就绪、后端未挂载（写接口等 Repository；C-03 裁决） ----
  { legacyPath: '/api/mobile/patrol/submit', pages: ['check', 'confirm'], v1: (ctx) => createInspection(ctx as any), status: 'BLOCKED_GATE', blockedBy: 'C-07' },
  { legacyPath: '/api/mobile/patrol/records', pages: ['records', 'detail'], v1: (ctx) => listInspections(ctx as any), status: 'READY' }, // P04 ROUTE_MOUNTED(P03)+WP-C records 页真实接线
  { legacyPath: '/api/mobile/hazard/submit', pages: ['hazard/form'], v1: (ctx) => createHazard(ctx as any), status: 'BLOCKED_GATE', blockedBy: 'REPOSITORY' },
  { legacyPath: '/api/mobile/hazard/list', pages: ['hazard/list'], v1: (ctx) => listHazards(ctx as any), status: 'REPOSITORY_READY' }, // WP-C 审计表已实测；主表列表路由待挂载
  { legacyPath: '/api/mobile/hazard/rectify', pages: ['hazard/rectify'], v1: (ctx) => transitionHazard(ctx.hazardId, 'rectifying', ctx.comment), status: 'BLOCKED_GATE', blockedBy: 'C-03' },
  { legacyPath: '/api/mobile/hazard/review', pages: ['hazard/review'], v1: (ctx) => transitionHazard(ctx.hazardId, ctx.decision === 'approved' ? 'closed' : 'rectifying', ctx.comment), status: 'BLOCKED_GATE', blockedBy: 'C-03' },
  { legacyPath: '/api/mobile/training/list', pages: ['training/list'], v1: (ctx) => listActivities(ctx as any), status: 'READY' }, // P04 ROUTE_MOUNTED(P03)+WP-C training/list 页查看模式接线（审核模式保持旧通道）
  { legacyPath: '/api/mobile/training/submit', pages: ['training/form'], v1: (ctx) => submitActivity(ctx as any), status: 'BLOCKED_GATE', blockedBy: 'REPOSITORY' },
  { legacyPath: '/api/mobile/training/review', pages: ['training/*'], v1: (ctx) => reviewActivity(ctx.activityRecordId, ctx.decision, ctx.comment), status: 'BLOCKED_GATE', blockedBy: 'C-03' },
  { legacyPath: '/api/mobile/violation/submit', pages: ['vio'], v1: (ctx) => submitThreeViolation(ctx as any), status: 'BLOCKED_GATE', blockedBy: 'C-03' },
  { legacyPath: '/api/mobile/violation/list', pages: ['vio'], v1: (ctx) => listThreeViolations(ctx as any), status: 'READY' }, // P04 WP-B /three-violations 只读路由已挂载+隔离库 13 PASS（写路径仍 C-03 BLOCKED）
  { legacyPath: '/api/mobile/summary', pages: ['home', 'check'], v1: (ctx) => getHomeAggregate(ctx && ctx.date), status: 'READY' }, // P04 ROUTE_MOUNTED(P03)+WP-C home 页真实接线
  { legacyPath: '/api/mobile/me', pages: ['me'], v1: () => getProfile(), status: 'READY' }, // P04 ROUTE_MOUNTED(P03 R03 /me)+WP-C me 页真实接线
  { legacyPath: '/api/mobile/edu/status', pages: ['me', 'training/onboard'], v1: () => getMyEducationStatus(), status: 'READY' }, // P04 ROUTE_MOUNTED(P03)；P06 WP-D me 页已接线只读快照
  { legacyPath: '/api/mobile/inductions', pages: ['me', 'person', 'training/onboard'], v1: (ctx) => listInductions(ctx as any), status: 'READY' }, // P04 ROUTE_MOUNTED(P03)；P06 WP-D me 页已接线只读区块
  // ---- NO_CONTRACT：旧通道独有语义，需产品裁决 ----
  { legacyPath: '/api/mobile/inbox', pages: ['home', 'stat', 'me'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/dispatched', pages: ['stat'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/assign', pages: ['rectify', 'hazard/assign'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/assign/complete', pages: ['rectify'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/hazard/assign', pages: ['hazard/assign'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/hazard/assignable', pages: ['hazard/assign'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/hazard/todos', pages: ['hazard/todos'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/hazard/detail', pages: ['hazard/detail'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/hazard/ai-fill', pages: ['hazard/form'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/training/detail', pages: ['training/detail'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/training/todos', pages: ['training/todos'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/training/summary', pages: ['training/*'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/training/onboard/submit', pages: ['training/onboard'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/training/onboard/candidates', pages: ['training/onboard'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/training/inspect/candidates', pages: ['training/inspect'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/org/subordinates', pages: ['rectify', 'person'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/roster', pages: ['person'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' },
  { legacyPath: '/api/mobile/patrol/meta', pages: ['check', 'vio'], v1: null, status: 'NO_CONTRACT', blockedBy: 'PRODUCT_DECISION' }, // 槽位白名单等 C-06
]

/** 适配入口：按旧端点查映射；BLOCKED_GATE 且后端未挂载时页面收到受控错误（绝不静默假成功） */
export function adaptLegacyCall(legacyPath: string, ctx?: any): Promise<ApiResult<any>> {
  const m = PAGE_API_MAPPING.find((x) => x.legacyPath === legacyPath)
  if (!m) return Promise.resolve({ ok: false, status: 404, body: null, errorCode: 'UNKNOWN_LEGACY_ENDPOINT', message: '旧端点未登记：' + legacyPath })
  if (m.status === 'NO_CONTRACT') return Promise.resolve(blockedResult('PRODUCT_DECISION'))
  if (m.status === 'BLOCKED_GATE') return Promise.resolve(blockedResult(m.blockedBy || 'REPOSITORY'))
  if (m.status === 'REPOSITORY_READY') {
    // P04 后仅 hazard/list 等仍处此态（主表列表路由未挂载）——受控 501，不伪造业务成功
    return Promise.resolve({ ok: false, status: 501, body: null, errorCode: 'ROUTE_NOT_MOUNTED', message: '后端 Repository 已就绪但路由未挂载（等待集成开放）' })
  }
  if (!m.v1) return Promise.resolve({ ok: false, status: 501, body: null, errorCode: 'USE_EXISTING_CHANNEL', message: '该能力走既有通道（认证/附件），见 mobileV1.ts / client.ts' })
  return m.v1(ctx || {})
}

export { createInspection, listInspections, createHazard, listHazards, transitionHazard, listActivities, submitActivity, batchSubmitActivities, reviewActivity, listInductions, getMyEducationStatus, getHomeAggregate, getProfile, uploadV1Attachment, submitThreeViolation, listThreeViolations }
