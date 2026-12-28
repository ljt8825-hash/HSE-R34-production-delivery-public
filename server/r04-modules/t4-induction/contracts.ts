/**
 * HSE-R04 T4 入职与三级教育 — 契约草案（含 onApprovedInTx 调用契约）
 * 状态：DRAFT（C-05 未确认前不得执行正式迁移与审核回写逻辑）
 *
 * T0 现状（db431a18 实测）：server/services/inductionLedgerService.js 为缺失桩（T0 收尾项）；
 * 本文件为 T4 模块侧契约草案，不是 T0 桩的实现。
 */

export interface InductionRecordDTO {
  id: string
  clientRequestId: string
  userId: string                // 入职人
  townshipCode: string
  position: string
  hiredAt: string               // 入职日期
  onboardTrainingStatus: 'pending' | 'submitted' | 'approved' | 'rejected'
  // C-05 候选：重复入职不覆盖历史 —— 同一 userId 多次入职各自独立记录（id 区分），无唯一约束冲突
}

/** C-05 候选：三级教育台账独立数据结构草案（不与入职混表） */
export interface SafetyEducationLedgerDTO {
  id: string
  userId: string
  level: 'company' | 'department' | 'team'   // 三级：公司级/部门级/班组级
  completedAt: string
  certificateAttachment: { slot: string; attachmentId: string } | null
  relatedInductionId: string | null          // 关联入职记录（可空：补录历史台账）
  version: number                            // C-05 候选：版本递增
}

/**
 * C-05 候选 onApprovedInTx 调用契约（T4 ↔ T0 底座）：
 * - 签名：onApprovedInTx(tx: PgTx, ctx: { inductionId: string; approverId: string }) => Promise<void>
 * - 时机：入职审核通过的事务内、写 approved 状态同事务调用；
 * - 幂等：重复回调（同 inductionId 已 approved）→ 直接返回成功，不重复更新教育状态、不 version+1；
 * - 版本：SafetyEducationLedger 相关人员当前教育状态更新必须 version+1 且留 updated_at；
 * - 失败：onApprovedInTx 抛错 → 整个审核事务回滚（审核状态不落地）。
 */
export interface OnApprovedInTxCtx {
  inductionId: string
  approverId: string
}

/** 查询契约（候选） */
export interface InductionQueryInput {
  userId?: string
  townshipCode?: string
  onboardTrainingStatus?: InductionRecordDTO['onboardTrainingStatus']
  page: number; pageSize: number
}
