/**
 * HSE-R04 T2 隐患治理 + AI 识图 — 状态机与 AI 建议边界契约草案
 * 状态：DRAFT（C-03 权限、C-07 权威表未确认前不得冻结）
 */

export type HazardStatus =
  | 'draft'        // 录入/上报
  | 'submitted'    // 已提交待审核
  | 'rectifying'   // 整改中
  | 'rectified'    // 已整改待复查
  | 'rechecking'   // 复查中
  | 'closed'       // 已关闭
  | 'rejected'     // 审核退回（回到提交方）

/** 合法状态流转表（唯一权威，任何代码不得绕过） */
export const HAZARD_TRANSITIONS: Record<HazardStatus, HazardStatus[]> = {
  draft:      ['submitted'],
  submitted:  ['rectifying', 'rejected'],
  rectifying: ['rectified'],
  rectified:  ['rechecking', 'rectifying'],
  rechecking: ['closed', 'rectifying'],
  rejected:   ['draft'],
  closed:     [],
}

/** 状态流转输入（越权与状态校验在 Service 层强制） */
export interface HazardTransitionInput {
  hazardId: string
  target: HazardStatus
  actorUserId: string
  comment?: string
  attachments?: { slot: string; attachmentId: string }[] // C-06 未确认前槽位规则不冻结
}

/**
 * AI 识图边界（硬性规则，不随业务裁决变化）：
 * 1. AI 识图仅产生 HazardAiSuggestion，绝不直接写 hazards 正式结论/状态。
 * 2. 人工确认（confirmSuggestion）后才更新正式业务状态，且走 HAZARD_TRANSITIONS。
 * 3. suggestion 全量留痕（模型、置信度、图片引用、确认人）。
 */
export interface HazardAiSuggestion {
  id: string
  imageAttachmentId: string
  suggestedRiskLevel: 'low' | 'medium' | 'high' | 'major'
  suggestedCategory: string
  confidence: number           // 0~1
  modelVersion: string
  confirmedBy: string | null   // 人工确认人；null=未确认
  confirmedAt: string | null
  outcome: 'pending' | 'confirmed' | 'discarded'
}

export function assertTransition(from: HazardStatus, to: HazardStatus): void {
  if (!HAZARD_TRANSITIONS[from].includes(to)) {
    throw new Error(`ILLEGAL_TRANSITION ${from} -> ${to}`)
  }
}
