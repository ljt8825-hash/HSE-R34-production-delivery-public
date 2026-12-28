/**
 * HSE-R04 T5 首页与个人中心 — DTO 契约草案（只读聚合）
 * 状态：DRAFT；不依赖未冻结的 T1 统计 Service 签名——通过 StatisticsAdapter 接口适配层解耦。
 */

/** 统计适配层：T1 契约冻结前，T5 只依赖此接口；冻结后以实现类接入联调 */
export interface StatisticsAdapter {
  getPatrolCounts(range: { from: string; to: string }): Promise<{ total: number; hazardsFound: number }>
  getHazardCounts(range: { from: string; to: string }): Promise<{ open: number; closed: number; overdue: number }>
  getTrainingCounts(range: { from: string; to: string }): Promise<{ planned: number; completed: number }>
}

/** 首页聚合 DTO（mock 驱动，见 mock-data.ts） */
export interface HomeAggregateDTO {
  userBrief: { userId: string; displayName: string; townshipName: string }
  todayStats: { patrolCount: number; hazardOpen: number; trainingCompleted: number }
  pendingTodos: { hazardRectifyDue: number; trainingDue: number }
  fetchedAt: string
  source: 'mock' | 'live'
}

/** 个人中心数据契约 */
export interface ProfileDTO {
  userId: string
  displayName: string
  roles: string[]                 // 仅接受后端 permissions 数组派生，禁止中文角色推断（T0A-14 契约）
  townshipCode: string
  position: string | null
  educationStatus: { company: boolean; department: boolean; team: boolean } | null
  unreadNoticeCount: number
}

/** 只读查询 Service 草案（无写路径；缓存边界见 IMPLEMENTATION-PLAN） */
export function buildHomeAggregate(
  adapter: StatisticsAdapter,
  userBrief: HomeAggregateDTO['userBrief'],
  pendingTodos: HomeAggregateDTO['pendingTodos'],
  now: string,
): Promise<HomeAggregateDTO>
