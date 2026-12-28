/**
 * HSE-R04-P04 WP-C：页面级 v1 切换层（仓库副本，不触碰 D 盘原件）
 *
 * 原则：
 * - 只允许调用本轮真实挂载的只读路由（/patrol/records、/training/activities、
 *   /hazard/transition-audit/:id、/inductions、/edu/status、/summary、/me、/three-violations）。
 * - v1 请求经 utils/request.ts 既有 T0A 认证状态机（401 单飞刷新+会话隔离），零 wx.request 直调。
 * - 回退：v1 返回 404/501（后端未升级/路由未挂）时自动回退旧通道并在结果中标注 channel，
 *   页面可展示数据来源；其余错误（401/403/500/网络）不回退、如实上抛，绝不伪造成功。
 * - 写接口不在此层出现：C-03/C-06/C-07 未批准，BLOCKED_GATE 仍由 v1PageAdapter 受控返回。
 * - 回退开关：P04_V1_ENABLED=false 一行回滚全部页面到旧通道（无需重新发版逻辑）。
 */
import { request } from '../utils/request'
import { ApiResult, buildApiResult } from '../utils/api'
import { V1_PREFIX } from './mobileV1Domains'

export const P04_V1_ENABLED = true

export type Channel = 'v1' | 'legacy' | 'v1_failed_fallback_legacy'

function wrap<T>(res: { status: number; data?: any }): ApiResult<T> {
  return buildApiResult<T>({ status: res.status, data: res.data })
}

/** v1 优先 + 受控回退：404/501（路由缺失）→ 回退 legacy；其余如实返回 */
async function v1First(legacyPath: string, v1Path: string, opts: { method?: 'GET' | 'POST'; data?: any } = {}): Promise<{ res: { status: number; data?: any }; channel: Channel }> {
  if (P04_V1_ENABLED) {
    const res = await request(v1Path, { method: opts.method || 'GET', data: opts.data })
    if (res.status !== 404 && res.status !== 501) {
      return { res, channel: 'v1' }
    }
    // 路由未挂载/后端未升级：受控回退旧通道
  }
  const res = await request(legacyPath, { method: opts.method || 'GET', data: opts.data })
  return { res, channel: P04_V1_ENABLED ? 'v1_failed_fallback_legacy' : 'legacy' }
}

// ---------- 1. 巡查记录列表（records 页）----------
export async function loadPatrolRecordsLegacyShape(params: { offset: number; limit: number; mine?: boolean; month?: string }) {
  // v1 分页：page/pageSize/from；legacy 分页：offset/limit/mine/month（两套参数各自构造，不混用）
  const v1Page = Math.floor(params.offset / Math.max(1, params.limit)) + 1
  const v1Qs: string[] = ['page=' + v1Page, 'pageSize=' + params.limit]
  if (params.month) v1Qs.push('from=' + params.month + '-01')
  const legacyQs: string[] = ['offset=' + params.offset, 'limit=' + params.limit]
  if (params.mine) legacyQs.push('mine=1')
  if (params.month) legacyQs.push('month=' + params.month)
  const { res, channel } = await v1First('/api/mobile/patrol/records?' + legacyQs.join('&'), `${V1_PREFIX}/patrol/records?` + v1Qs.join('&'))
  const body = res.data || {}
  // v1 → 页面旧形状映射（rows 字段对齐 records.ts ListItem 所需）
  if (channel !== 'legacy' && res.status === 200 && body.ok) {
    const rows: any[] = Array.isArray(body.data && body.data.rows) ? body.data.rows : []
    const pageSize = Number((body.data && body.data.pageSize) || params.limit)
    const legacyShape = {
      success: true,
      records: rows.map((r) => ({
        record_id: String(r.id),
        is_violation: '否', // v1 036 表为巡查台账，三违另有台账；不伪造三违标记
        violation_desc: '',
        checker_name: r.inspector_employee_id ? ('员工#' + r.inspector_employee_id) : '—',
        grid: r.township_code || '',
        problem_type: '',
        inspection_time: r.inspected_at || r.created_at,
        created_at: r.created_at,
      })),
      has_more: rows.length >= pageSize,
      _channel: channel,
    }
    return { res: { status: 200, data: legacyShape }, channel }
  }
  return { res, channel }
}

// ---------- 2. 首页摘要（home 页；inbox 保持旧通道不变）----------
export async function loadHomeSummaryLegacyShape() {
  const { res, channel } = await v1First('/api/mobile/summary', `${V1_PREFIX}/summary`)
  const body = res.data || {}
  if (channel !== 'legacy' && res.status === 200 && body.ok) {
    const dto = body.data || {}
    const ts = dto.todayStats || {}
    // v1 四态 → 页面统计形状；unavailable 指标如实置 0 并带 _unavailable 标注（页面不伪造数值）
    const legacyShape = {
      success: true,
      today_patrol_count: ts.patrolCount == null ? 0 : ts.patrolCount,
      today_hazard_open: ts.hazardOpen == null ? 0 : ts.hazardOpen,
      today_training_completed: ts.trainingCompleted == null ? 0 : ts.trainingCompleted,
      _moduleStatus: dto.moduleStatus || {},
      _pendingTodos: dto.pendingTodos || {},
      _unavailable: Object.entries(dto.moduleStatus || {}).filter(([, v]) => v !== 'live').map(([k]) => k),
      _channel: channel,
    }
    return { res: { status: 200, data: legacyShape }, channel }
  }
  return { res, channel }
}

// ---------- 3. 个人中心（me 页）----------
export async function loadMeLegacyShape() {
  const { res, channel } = await v1First('/api/mobile/me', `${V1_PREFIX}/me`)
  const body = res.data || {}
  if (channel !== 'legacy' && res.status === 200 && body.success) {
    // v1 /me 的 employee 形状与旧通道兼容（name/employee_code/department），无需变换
    return { res: { status: 200, data: { ...body, _channel: channel } }, channel }
  }
  return { res, channel }
}

// ---------- 4. 培训/例会/三检列表（training/list 页）----------
export async function loadTrainingListLegacyShape(payload: { kind?: string; month?: string; town?: string; status?: string }) {
  const qs: string[] = []
  if (payload.kind && payload.kind !== 'all') {
    // 业务 kind → DB kind（sancha↔driver_three_check 与服务端同源映射）
    const KIND_TO_DB: Record<string, string> = { daily_training: 'daily_training', monthly_training: 'monthly_training', weekly_meeting: 'weekly_meeting', sancha: 'driver_three_check', daily: 'daily_training' }
    qs.push('kind=' + encodeURIComponent(KIND_TO_DB[payload.kind] || payload.kind))
  }
  if (payload.month) qs.push('month=' + encodeURIComponent(payload.month))
  if (payload.town) qs.push('town=' + encodeURIComponent(payload.town))
  const { res, channel } = await v1First('/api/mobile/training/list', `${V1_PREFIX}/training/activities?` + qs.join('&'))
  const body = res.data || {}
  if (channel !== 'legacy' && res.status === 200 && body.ok) {
    const rows: any[] = Array.isArray(body.data && body.data.rows) ? body.data.rows : []
    // v1 扁平行 → 页面 groups 形状（按批次聚合；缺失字段如实空串，不伪造）
    const byBatch = new Map<string, any[]>()
    for (const r of rows) {
      const key = String(r.batch_no || '未分批')
      if (!byBatch.has(key)) byBatch.set(key, [])
      byBatch.get(key)!.push(r)
    }
    const groups = Array.from(byBatch.entries()).map(([batch, items]) => ({
      batch,
      submitterName: (items[0] && items[0].submitter_name) || '—',
      submitterDept: (items[0] && items[0].submitter_dept) || '',
      town: (items[0] && items[0].town) || '',
      submitTime: (items[0] && (items[0].train_date || items[0].created_at)) || '',
      mode: 'view',
      items: items.map((it: any) => ({
        recordId: String(it.record_no || it.id),
        kind: String(it.kind || it.activity_kind || ''),
        category: '',
        month: String(it.month || ''),
        note: '',
        trainDate: String(it.train_date || ''),
        status: String(it.review_status || it.state_code || ''),
      })),
    }))
    return { res: { status: 200, data: { success: true, mode: 'view', groups, _channel: channel } }, channel }
  }
  return { res, channel }
}

// ---------- 5. 三违台账列表（P04 WP-B 新路由；供 vio/详情后续接线）----------
export async function listThreeViolationsV1(query: { page?: number; pageSize?: number; reviewStatus?: string; townshipCode?: string } = {}) {
  const qs: string[] = []
  if (query.page) qs.push('page=' + query.page)
  if (query.pageSize) qs.push('pageSize=' + query.pageSize)
  if (query.reviewStatus) qs.push('reviewStatus=' + encodeURIComponent(query.reviewStatus))
  if (query.townshipCode) qs.push('townshipCode=' + encodeURIComponent(query.townshipCode))
  const res = await request(`${V1_PREFIX}/three-violations?` + qs.join('&'))
  return wrap<any>(res)
}

export { wrap }
