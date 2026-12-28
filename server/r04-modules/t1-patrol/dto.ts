/**
 * HSE-R04 T1 巡查 / 三违 / 主台账 — 模块内部 DTO 契约草案
 * 状态：DRAFT（候选契约，C-03/C-06/C-07 未确认前不得冻结；不含任何迁移 SQL）
 * 基线：db431a18；权威表候选（C-07）：grid_inspection_records（巡查）、hazards（隐患）
 */

/** 巡查记录（权威表 grid_inspection_records 映射；C-07 未确认前为候选形态） */
export interface GridInspectionRecordDTO {
  id: string                    // UUID，服务端生成
  clientRequestId: string       // 幂等键（T0A-12 契约复用）
  sourceModule: 'patrol'        // 数据来源固定为巡查模块
  townshipCode: string          // 乡镇编码（组织维度，必传）
  projectId: string | null      // 项目（可空，视业务配置）
  gridCode: string | null       // 网格编码（可空）
  inspectorUserId: string       // 巡查人 = 当前会话用户，禁止前端伪造
  inspectedAt: string           // 巡查时间（ISO8601）
  location: { lat: number; lng: number; address: string | null } | null
  content: string               // 巡查内容
  riskLevelFound: 'low' | 'medium' | 'high' | 'major' | null // 发现风险等级（联动风险模块，本轮只读引用）
  hazardIds: string[]           // 发现的隐患 → hazards.id（关联字段，非第三张主表，C-07 候选）
  attachmentSlots: AttachmentSlotRef[]
  createdAt: string; updatedAt: string
}

export interface AttachmentSlotRef {
  slot: string                  // 槽位名由业务配置定义（C-06 未确认前不得写死数量）
  attachmentId: string
}

/** 三违记录（独立业务对象，不与巡查混表） */
export interface ThreeViolationsRecordDTO {
  id: string
  clientRequestId: string
  townshipCode: string
  driverId: string | null       // 涉事驾驶员（车辆三违场景）
  vehicleId: string | null
  violatorUserId: string | null // 内部人员三违
  violationType: string         // 类型字典，由业务配置
  occurredAt: string
  evidenceSlots: AttachmentSlotRef[]
  reviewStatus: 'pending' | 'approved' | 'rejected'
  reviewedBy: string | null     // 审核人（C-03：不得自审）
  monthlyScoreImpact: number | null  // 乡镇月度考核影响分（联动考核模块，只读引用）
  createdAt: string; updatedAt: string
}

/** 隐患关联边（不建第三张巡查主表，C-07 候选） */
export interface InspectionHazardLink {
  inspectionId: string          // grid_inspection_records.id
  hazardId: string              // hazards.id
  linkedAt: string
  linkedBy: string
}

/** Outbox 写入边界（复用 T0 syncOutboxService，事件仅在业务事务内入队） */
export type T1OutboxEvent =
  | { type: 'patrol.record.created'; payload: { recordId: string } }
  | { type: 'threeviolations.record.created'; payload: { recordId: string } }
  | { type: 'hazard.linked.to.inspection'; payload: { inspectionId: string; hazardId: string } }
