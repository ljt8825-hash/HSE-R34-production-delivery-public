/**
 * HSE-R04 T3 培训 / 周例会 / 三检 — 批量提交与审核契约草案（复用 activityService.js）
 * 状态：DRAFT（C-04 批量审核、C-06 附件槽位未确认前不得冻结）
 *
 * 既有底座（db431a18 实测）：services/activityService.js（746 行核心）+ activityQueryService.js
 * + syncOutboxService.js + feishuOutboxWorker.js（重试/死信/幂等 fail-closed）
 */

export type ActivityKind = 'daily_training' | 'monthly_training' | 'weekly_meeting' | 'sancha'

/** C-04 候选：批量提交 items 数组、全有或全无事务 */
export interface BatchSubmitInput {
  kind: ActivityKind
  items: BatchItem[]            // C-04 候选：items 数组；空数组拒绝
  clientRequestId: string       // 批次级幂等键
}

export interface BatchItem {
  itemClientRequestId: string   // 条目级幂等键
  occurredAt: string
  content: string
  participantUserIds: string[]
  attachments: { slot: string; attachmentId: string }[] // C-06：槽位由业务配置
}

/** C-04 候选：审核改判必须保留历史，不允许静默覆盖已审核记录 */
export interface ReviewInput {
  activityRecordId: string
  decision: 'approved' | 'rejected'
  reviewerUserId: string        // C-03 通用规则：不得自审
  comment?: string
}

export interface ReviewHistoryEntry {
  seq: number                   // 版本递增，单调
  previousDecision: 'approved' | 'rejected' | null
  newDecision: 'approved' | 'rejected'
  changedBy: string
  changedAt: string
  comment?: string
}

/** 事务边界契约（候选实现说明，未实现代码）：
 * 1. batchSubmit：单个 PG 事务内逐条 insert + 幂等查重（itemClientRequestId + clientRequestId 双层），
 *    任一条失败 → 全部回滚（全有或全无）；Outbox 入队同事务。
 * 2. review：审核记录与 ReviewHistoryEntry 同一事务写入；已审核记录再改判 → 追加 history（seq+1），
 *    绝不 UPDATE 覆盖原判定字段（C-04 候选）。
 * 3. 附件版本链：审核改判后追加的附件以新版本行存储，原版本保留。
 */
