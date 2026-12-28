/**
 * 目标责任书版本管理 API（OBJECTIVES-TARGET-DATA-ENABLE-01）
 * 契约来源：server/routes/objectives/target-versions.js + server/services/targetVersionService.js
 * 挂载点：/api/objectives/target-versions（requestClient baseURL 已含 /api）。
 */
import { requestClient } from '#/api/request';

export namespace TargetVersionApi {
  /** 指标确认状态：未配置 / 待确认（草稿值） / 已确认 */
  export type ConfirmStatus = 'confirmed' | 'draft' | 'unconfigured';
  /** 责任书版本状态（沿用规则配置 contract.statuses） */
  export type VersionStatus = 'archived' | 'draft' | 'signed' | 'void';

  export interface VersionItem {
    id: number;
    contractNo: string | null;
    title: string;
    contractType: string;
    status: VersionStatus;
    version: string;
    periodYear: number | null;
    orgUnitId: number | null;
    department: string | null;
    township: string | null;
    contentSummary: string | null;
    remark: string | null;
    effectiveDate: string | null;
    expiryDate: string | null;
    createdAt: string;
    updatedAt: string;
    /** 指标摘要（列表聚合） */
    indicatorTotal: number;
    indicatorConfirmed: number;
  }

  export interface VersionListParams {
    page?: number;
    pageSize?: number;
    year?: number;
    status?: string;
    contractType?: string;
    keyword?: string;
  }

  export interface IndicatorItem {
    id: number;
    contractId: number;
    indicatorKey: string;
    indicatorName: string;
    category: string | null;
    /** 未配置时为 null */
    targetValue: number | null;
    targetUnit: string | null;
    periodYear: number;
    responsibleOrgUnitId: number | null;
    responsibleOrgName: string | null;
    description: string | null;
    confirmStatus: ConfirmStatus;
  }

  export interface VersionDetail {
    version: VersionItem;
    indicators: IndicatorItem[];
  }

  export interface VersionCreate {
    title?: string;
    periodYear: number;
    contractType: string;
    orgUnitId?: number | null;
    contentSummary?: string;
    remark?: string;
    version?: string;
  }

  export interface VersionUpdate {
    title?: string;
    periodYear?: number;
    contentSummary?: string;
    remark?: string;
  }

  export interface IndicatorSaveItem {
    indicatorKey: string;
    /** null=清空目标值（回到未配置） */
    targetValue?: number | null;
    confirmStatus: ConfirmStatus;
    description?: string;
  }

  export interface VersionStats {
    total: number;
    draft: number;
    signed: number;
    archived: number;
    voided: number;
  }

  export interface CatalogItem {
    key: string;
    name: string;
    category: string;
    unit: string;
    /** 参考默认值（仅占位展示，不等于已确认目标） */
    refValue: number;
    description: string;
  }

  export interface CatalogData {
    catalog: CatalogItem[];
    confirmStatuses: string[];
    contractTypes: string[];
  }

  export interface OrgOption {
    id: number;
    orgName: string;
    orgType: string;
    parentId: number | null;
  }
}

/** 版本列表（分页） */
export function getTargetVersionList(params: TargetVersionApi.VersionListParams) {
  return requestClient.get<{ list: TargetVersionApi.VersionItem[]; total: number }>(
    '/objectives/target-versions',
    { params },
  );
}

/** 版本详情（含指标） */
export function getTargetVersionDetail(id: number) {
  return requestClient.get<TargetVersionApi.VersionDetail>(`/objectives/target-versions/${id}`);
}

/** 新建版本（草稿，不自动生效） */
export function createTargetVersion(data: TargetVersionApi.VersionCreate) {
  return requestClient.post<TargetVersionApi.VersionItem>('/objectives/target-versions', data);
}

/** 更新版本基本信息（仅草稿） */
export function updateTargetVersion(id: number, data: TargetVersionApi.VersionUpdate) {
  return requestClient.put<TargetVersionApi.VersionItem>(`/objectives/target-versions/${id}`, data);
}

/** 保存指标目标值（仅草稿；confirmed 必须有目标值，显式 0 合法） */
export function saveTargetVersionIndicators(id: number, indicators: TargetVersionApi.IndicatorSaveItem[]) {
  return requestClient.put<TargetVersionApi.IndicatorItem[]>(
    `/objectives/target-versions/${id}/indicators`,
    { indicators },
  );
}

/** 版本生效（draft → signed；同口径旧生效版本自动归档保留） */
export function activateTargetVersion(id: number) {
  return requestClient.put<TargetVersionApi.VersionItem>(`/objectives/target-versions/${id}/activate`);
}

/** 版本归档（signed → archived，历史保留） */
export function archiveTargetVersion(id: number) {
  return requestClient.put<TargetVersionApi.VersionItem>(`/objectives/target-versions/${id}/archive`);
}

/** 版本废止（draft/signed → void） */
export function voidTargetVersion(id: number) {
  return requestClient.put<TargetVersionApi.VersionItem>(`/objectives/target-versions/${id}/void`);
}

/** 删除草稿版本（软删；生效/归档版本受历史保护禁止删除） */
export function deleteTargetVersion(id: number) {
  return requestClient.delete(`/objectives/target-versions/${id}`);
}

/** 版本统计 */
export function getTargetVersionStats() {
  return requestClient.get<TargetVersionApi.VersionStats>('/objectives/target-versions/stats');
}

/** 指标目录（含参考默认值占位口径） */
export function getTargetVersionCatalog() {
  return requestClient.get<TargetVersionApi.CatalogData>('/objectives/target-versions/catalog');
}

/** 适用组织选项（部门/作业中心/乡镇，公司内合法组织对象） */
export function getTargetVersionOrgOptions() {
  return requestClient.get<TargetVersionApi.OrgOption[]>('/objectives/target-versions/org-options');
}
