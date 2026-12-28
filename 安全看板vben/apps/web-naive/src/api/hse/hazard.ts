/**
 * 隐患排查治理 API（web-naive）
 *
 * 对应后端路由: server/routes/hazards.js (或 insurance.js 中的 hazards 部分)
 * 路由前缀: /hazards
 */
import { requestClient } from '#/api/request';

export namespace HazardApi {
  /** 隐患状态 */
  export type HazardStatus = 'discovered' | 'processing' | 'pending_review' | 'closed';

  /** 风险等级 */
  export type RiskLevel = '重大' | '一级' | '二级' | '三级';

  /** 隐患类型 */
  export type HazardType = '设施设备' | '作业环境' | '管理体系' | '人员行为' | '其他';

  /** 时效状态 */
  export type ExpiryStatus = 'normal' | 'expiring' | 'expired' | 'resolved' | 'unknown';

  /** 隐患列表项 */
  export interface HazardItem {
    id: number;
    no?: number | null;
    description: string;
    measure?: string;
    hazardType?: string | null;
    riskLevel?: string | null;
    /** D 线：组织归属（后端 hse_org_unit 解析；legacy 数据可能为空） */
    orgUnitId?: number | null;
    orgUnitName?: string | null;
    responsibleDept?: string;
    location?: string;
    checkDate?: string | null;
    fixDate?: string | null;
    rectification?: string;
    rectifyDate?: string | null;
    reviewDate?: string | null;
    reviewResult?: string | null;
    deadlineDays?: number;
    status?: HazardStatus | string;
    expiryStatus?: ExpiryStatus | string;
    checker?: string;
    fixer?: string;
    finderId?: number | null;
    responsibleId?: number | null;
    correctorId?: number | null;
    reviewerId?: number | null;
    checkerId?: number | null;
    fixerId?: number | null;
    remark?: string;
    relatedRiskId?: number | null;
    createdAt?: string;
    updatedAt?: string;
  }

  /** 隐患列表查询参数 */
  export interface HazardListParams {
    page?: number;
    pageSize?: number;
    keyword?: string;
    hazardType?: string;
    riskLevel?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    sortField?: string;
    sortOrder?: 'asc' | 'desc';
  }

  /** 隐患表单数据 */
  export interface HazardFormData {
    description: string;
    measure?: string;
    hazardType?: string;
    riskLevel?: string;
    location?: string;
    checkDate?: string;
    fixDate?: string | null;
    rectification?: string;
    rectifyDate?: string | null;
    reviewDate?: string | null;
    deadlineDays?: number;
    status?: string;
    checker?: string;
    fixer?: string;
    remark?: string;
  }

  /** 隐患统计 */
  export interface HazardStats {
    total: number;
    discovered: number;
    processing: number;
    pendingReview: number;
    closed: number;
    highRiskCount: number;
    overdueCount?: number;
    resolved?: number;
    unresolved?: number;
  }

  /** 隐患增强统计（统计分析抽屉：总体 + 部门/岗位/区域排行 + 重复隐患） */
  export interface HazardStatsEnhanced extends HazardStats {
    byDepartment: { departmentName: string; total: number }[];
    byPosition: { positionName: string; total: number }[];
    byRegion: { region: string; total: number }[];
    repeatedHazards: {
      description: string;
      repeatCount: number;
      firstDiscovered: string;
      lastDiscovered: string;
    }[];
  }

  /** 隐患附件（R29：统一 biz_attachments 为正 ID；旧 hazard_attachments 只读兼容为负 ID） */
  export interface HazardAttachment {
    id: number;
    hazardId: number;
    filename: string;
    originalName: string;
    fileType: string;
    fileSize: number;
    fileUrl: string;
    version: string;
    uploadedBy?: string;
    isLatest: boolean;
    isDeleted: boolean;
    canDelete?: boolean;
    source?: string;
    createdAt: string;
    updatedAt: string;
  }

  /** 隐患版本履历 */
  export interface HazardVersionRecord {
    id: number | string;
    hazardId: number;
    version: string;
    changeType: 'create' | 'update' | 'import' | 'revise' | 'delete';
    changeSummary?: string;
    changedBy?: string;
    createdAt: string;
    source?: string;
  }

  /** 隐患关联风险点（详情抽屉联动展示） */
  export interface RelatedRisk {
    id: number;
    name: string;
    level: string;
    type?: string;
    location?: string;
    area?: string;
    status?: string;
    measures?: string;
    assessmentDate?: string | null;
    reviewCycle?: number | null;
    lastHazardCheckDate?: string | null;
    hazardCount?: number;
  }
}

// 顶层类型别名（与 web-antd 基线 insurance.ts 顶层导出保持一致，供视图按名引用）
export type HazardAttachment = HazardApi.HazardAttachment;
export type HazardVersionRecord = HazardApi.HazardVersionRecord;
export type HazardStatsEnhanced = HazardApi.HazardStatsEnhanced;

const BASE = '/hazards';
/** R28 WP-C：PC 隐患核心链路统一切换到 PG 权威写服务（/api/hse/v1） */
const V1_BASE = '/hse/v1';

function mapV1Row(row: any): HazardApi.HazardItem {
  if (!row) return row;
  return {
    id: Number(row.id),
    no: row.no ?? null,
    description: row.description ?? '',
    measure: row.measure ?? undefined,
    hazardType: row.hazard_type ?? row.hazardType ?? null,
    riskLevel: row.risk_level ?? row.riskLevel ?? null,
    location: row.location ?? '',
    checkDate: row.hazard_date ?? row.checkDate ?? null,
    fixDate: row.fix_date ?? row.fixDate ?? null,
    rectification: row.rectification ?? undefined,
    rectifyDate: row.rectify_date ?? row.rectifyDate ?? null,
    reviewDate: row.review_date ?? row.reviewDate ?? null,
    reviewResult: row.review_result ?? row.reviewResult ?? null,
    deadlineDays: row.deadline_days ?? row.deadlineDays ?? undefined,
    status: row.status,
    responsibleId: row.responsible_id ?? row.responsibleId ?? null,
    finderId: row.finder_id ?? row.finderId ?? null,
    correctorId: row.corrector_id ?? row.correctorId ?? null,
    reviewerId: row.reviewer_id ?? row.reviewerId ?? null,
    checkerId: row.checker_id ?? row.checkerId ?? null,
    fixerId: row.fixer_id ?? row.fixerId ?? null,
    remark: row.remark ?? undefined,
    relatedRiskId: row.related_risk_id ?? row.relatedRiskId ?? null,
    createdAt: row.created_at ?? row.createdAt ?? undefined,
    updatedAt: row.updated_at ?? row.updatedAt ?? undefined,
  };
}

/** 隐患列表（统一 PG 只读 API；旧路由仅保留附件/版本等边缘能力） */
export async function getHazardList(params: HazardApi.HazardListParams) {
  const v1Params: Record<string, any> = {
    page: params.page,
    pageSize: params.pageSize,
    status: params.status || undefined,
    from: params.startDate || undefined,
    to: params.endDate || undefined,
  };
  const res = await requestClient.get<{ rows: any[]; total: number; page: number; pageSize: number }>(
    `${V1_BASE}/hazard/list`,
    { params: v1Params },
  );
  let list = (res.rows || []).map(mapV1Row);
  // v1 列表暂未支持 keyword/hazardType/riskLevel 服务端过滤，前端在当前页做最小过滤
  if (params.keyword) {
    const kw = String(params.keyword).toLowerCase();
    list = list.filter((r) => String(r.description || '').toLowerCase().includes(kw) || String(r.location || '').toLowerCase().includes(kw));
  }
  if (params.hazardType) list = list.filter((r) => r.hazardType === params.hazardType);
  if (params.riskLevel) list = list.filter((r) => r.riskLevel === params.riskLevel);
  return { list, total: res.total ?? list.length, page: res.page ?? params.page ?? 1, pageSize: res.pageSize ?? params.pageSize ?? 20 };
}

/** 隐患统计（统一 PG 聚合，fail-closed） */
export async function getHazardStats() {
  return requestClient.get<HazardApi.HazardStatsEnhanced>(`${V1_BASE}/hazard/stats`);
}

/** 隐患详情 */
export async function getHazardDetail(id: number) {
  const row = await requestClient.get<any>(`${V1_BASE}/hazard/${id}`);
  return mapV1Row(row) as HazardApi.HazardItem;
}

/** 新增隐患（统一 PG 上报服务：写入 hazards + workflow + transition audit） */
export async function createHazard(data: HazardApi.HazardFormData) {
  const payload: Record<string, any> = {
    description: data.description,
    hazardType: data.hazardType || undefined,
    riskLevel: data.riskLevel || undefined,
    location: data.location || undefined,
    hazardDate: data.checkDate || undefined,
    deadlineDays: data.deadlineDays,
    comment: data.measure || undefined,
  };
  const res = await requestClient.post<any>(`${V1_BASE}/hazard/report`, payload);
  return mapV1Row(res?.record || res?.data || res) as HazardApi.HazardItem;
}

/** 更新隐患（R29：统一 PG 编辑服务，事务内更新主表+workflow 版本+hazard_versions 审计） */
export async function updateHazard(
  id: number,
  data: Partial<HazardApi.HazardFormData>,
) {
  const payload: Record<string, any> = {};
  if (data.description !== undefined) payload.description = data.description;
  if (data.measure !== undefined) payload.measure = data.measure;
  if (data.hazardType !== undefined) payload.hazardType = data.hazardType;
  if (data.riskLevel !== undefined) payload.riskLevel = data.riskLevel;
  if (data.location !== undefined) payload.location = data.location;
  if (data.checkDate !== undefined) payload.hazardDate = data.checkDate || null;
  if (data.fixDate !== undefined) payload.fixDate = data.fixDate || null;
  if (data.deadlineDays !== undefined) payload.deadlineDays = data.deadlineDays;
  if (data.remark !== undefined) payload.remark = data.remark;
  const res = await requestClient.put<any>(`${V1_BASE}/hazard/${id}`, payload);
  return mapV1Row(res?.record || res?.data || res) as HazardApi.HazardItem;
}

/** 删除隐患（R29：统一 PG 软删除，仅 submitted 可删，保留历史并写入审计） */
export async function deleteHazard(id: number) {
  return requestClient.post(`${V1_BASE}/hazard/${id}/delete`, {});
}

/** 导出隐患列表（CSV，保留旧只读导出接口） */
export async function exportHazards() {
  return requestClient.download(`${BASE}/export`);
}

// ========== 隐患附件（R29：统一 biz_attachments + 旧 hazard_attachments 只读兼容） ==========

/** 附件列表 */
export async function getHazardAttachments(hazardId: number, version?: string) {
  const res = await requestClient.get<any>(`${V1_BASE}/hazard/${hazardId}/attachments`);
  const items = Array.isArray(res) ? res : (res?.items || []);
  const list = items.map((r: any) => ({
    ...r,
    id: Number(r.id),
    hazardId: Number(r.hazardId ?? hazardId),
    isLatest: Boolean(r.isLatest),
    isDeleted: Boolean(r.isDeleted),
    canDelete: r.canDelete !== false && Number(r.id) > 0,
  })) as HazardApi.HazardAttachment[];
  return version ? list.filter((r) => r.version === version) : list;
}

/** 上传附件（R29：multipart 上传到统一 biz_attachments 并绑定到隐患，slot=scene） */
export async function uploadHazardAttachment(
  hazardId: number,
  file: File,
  options: { version?: string; uploadedBy?: string; slot?: string } = {},
) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('slot', options.slot || 'scene');
  if (options.version) formData.append('version', options.version);
  if (options.uploadedBy) formData.append('uploaded_by', options.uploadedBy);
  return requestClient.post<any>(
    `${V1_BASE}/hazard/${hazardId}/attachments`,
    formData,
    { headers: { 'Content-Type': undefined as unknown as string } },
  );
}

/** 删除附件（R29：统一 PG 软删除，仅 biz_attachments 正 ID 可删；旧附件只读拒绝） */
export async function deleteHazardAttachment(hazardId: number, attachmentId: number) {
  if (Number(attachmentId) <= 0) {
    return Promise.reject(new Error('历史旧附件为只读兼容记录，不允许删除'));
  }
  return requestClient.post(`${V1_BASE}/hazard/${hazardId}/attachments/${attachmentId}/delete`, {});
}

/** 受权下载附件字节（携带当前登录 JWT，避免 window.open 裸链越权） */
export async function downloadHazardAttachment(hazardId: number, attachmentId: number) {
  return requestClient.download(`${V1_BASE}/hazard/${hazardId}/attachments/${attachmentId}/content`);
}

// ========== 版本履历（R29：统一审计/状态迁移/旧版本表只读兼容） ==========

/** 隐患版本履历 */
export async function getHazardVersions(hazardId: number) {
  const res = await requestClient.get<any>(`${V1_BASE}/hazard/${hazardId}/versions`);
  return (res?.items || []) as HazardVersionRecord[];
}

// ========== 隐患 → 风险 反向联动 ==========

/** 查询隐患关联的风险点信息（无关联返回 null） */
export async function getRelatedRisk(hazardId: number) {
  return requestClient.get<HazardApi.RelatedRisk | null>(
    `${BASE}/${hazardId}/related-risk`,
  );
}

// ========== 隐患治理闭环流程（统一 PG 状态机：submitted → rectifying → rechecking → closed） ==========

/** 指派整改（统一 PG 写服务）；需 hse:hazard:update 权限 */
export async function assignHazard(
  id: number,
  data: { assigneeEmployeeId: number; deadlineDays?: number; comment?: string },
) {
  const res = await requestClient.post<any>(`${V1_BASE}/hazard/${id}/assign`, data);
  return mapV1Row(res?.record || res?.data || res) as HazardApi.HazardItem;
}

/** 整改提交（统一 PG 写服务：整改完成直接进入待复查 rechecking） */
export async function rectifyHazard(
  id: number,
  data: { correctorId?: number; rectification?: string; rectifyDate?: string; comment?: string; attachmentIds?: number[] },
) {
  const res = await requestClient.post<any>(`${V1_BASE}/hazard/${id}/rectify`, {
    rectification: data.rectification || '',
    comment: data.comment || undefined,
    attachmentIds: data.attachmentIds,
  });
  return mapV1Row(res?.record || res?.data || res) as HazardApi.HazardItem;
}

/** 提交复查：统一 PG 流程中整改提交即进入 pending_review，前端不再单独调用旧接口 */
export async function submitReviewHazard(id: number) {
  return getHazardDetail(id);
}

// ========== FIX-09：受权限控制的复查写入 ==========
// 统一 PG 写服务中 decision=approved 直接关闭、rejected 回退整改；
// 按钮可见性由 ./actions.ts 按“状态 + 权限码”双重控制，默认无权限 fail-closed。

/** 复查提交（pass → approved 关闭；fail → rejected 回退整改）；需 hse:hazard:review 权限 */
export async function reviewHazard(
  id: number,
  data: { reviewResult: 'pass' | 'fail'; reviewNote?: string; reviewDate?: string },
) {
  const decision = data.reviewResult === 'pass' ? 'approved' : 'rejected';
  const res = await requestClient.post<any>(`${V1_BASE}/hazard/${id}/review`, {
    decision,
    comment: data.reviewNote || (decision === 'rejected' ? '复查不合格，退回整改' : undefined),
  });
  return mapV1Row(res?.record || res?.data || res) as HazardApi.HazardItem;
}

/** 正式关闭：统一 PG 流程中复查通过即关闭，保留导出供旧调用方兼容（不写库） */
export async function closeHazard(id: number, _data: { closeNote?: string } = {}) {
  return getHazardDetail(id);
}

// ========== 隐患提醒 ==========

export interface HighRiskReminderResult {
  list: HazardApi.HazardItem[];
  total: number;
}

export interface OverdueReminderResult {
  list: (HazardApi.HazardItem & { responsibleName?: string; overdueDays?: number })[];
  total: number;
}

export interface ResponsibleOverdueItem {
  responsibleId: number;
  responsibleName: string;
  department?: string;
  position?: string;
  totalHazards: number;
  closedHazards: number;
  overdueHazards: number;
}

export interface ResponsibleOverdueResult {
  list: ResponsibleOverdueItem[];
  total: number;
}

/** 重大隐患提醒（R29：统一 PG，fail-closed） */
export async function getHighRiskReminders() {
  return requestClient.get<HighRiskReminderResult>(`${V1_BASE}/hazard/reminders/high-risk`);
}

/** 超期隐患提醒（R29：统一 PG，fail-closed） */
export async function getOverdueReminders() {
  return requestClient.get<OverdueReminderResult>(`${V1_BASE}/hazard/reminders/overdue`);
}

/** 责任人超期统计（R29：统一 PG，fail-closed） */
export async function getResponsibleOverdueAnalysis() {
  return requestClient.get<ResponsibleOverdueResult>(
    `${V1_BASE}/hazard/analysis/responsible-overdue`,
  );
}
