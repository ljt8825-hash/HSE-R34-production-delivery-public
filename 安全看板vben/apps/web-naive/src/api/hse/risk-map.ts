/**
 * 风险地图真实数据 API（LINE D）
 *
 * 挂载点：/api/risk-control/map
 * 数据真源：risk_sources；无真实坐标的记录显式标记「待定位」，不由前端生成坐标。
 */
import { requestClient } from '#/api/request';

export namespace RiskMapApi {
  export interface Point {
    id: number | string;
    sourceId?: string | null;
    name: string;
    type: string;
    category: string;
    location: string;
    accidentType: string;
    level: string;
    measures: string;
    emergency: string;
    /** 真实坐标；待定位记录恒为 null，前端不得用任何算法生成替代值 */
    lat: number | null;
    lng: number | null;
    area: string;
    sheet: string;
    status: string;
    responsibleDept: string;
    responsiblePerson: string;
    jobName?: string;
    jobType?: string;
    postName?: string;
    controlMeasures?: Record<string, unknown>;
    hazardCount?: number;
    assessmentMethod?: string;
    assessmentScore?: number | string | null;
    /** 真值：已定位 / 待定位 */
    locationStatus: '已定位' | '待定位';
    createdAt?: string;
    updatedAt?: string;
  }

  export interface Query {
    page?: number;
    pageSize?: number;
    /** 风险名称模糊 */
    name?: string;
    /** 综合关键字（名称/位置/编号/类型/类别） */
    keyword?: string;
    level?: string;
    levels?: string[];
    /** 类别：单值或多选（后端同时兼容 category[]） */
    category?: string | string[];
    type?: string;
    /** 作业区域（area） */
    area?: string;
    /** 责任单位 / 组织（responsibleDept），兼容 org / responsibleUnit 别名 */
    org?: string;
    responsibleDept?: string;
    /** 责任人 */
    responsiblePerson?: string;
    /** 管控措施关键字（measures / controlMeasures） */
    controlMeasure?: string;
    status?: string;
    /** all=全部 / located=已定位 / unlocated=待定位 */
    locationStatus?: 'all' | 'located' | 'unlocated';
    sortField?: string;
    sortOrder?: 'asc' | 'desc';
  }

  export interface Summary {
    total: number;
    located: number;
    unlocated: number;
    byLevel: Record<string, number>;
  }

  export interface PointResult {
    list: Point[];
    total: number;
    page: number;
    pageSize: number;
    summary: Summary;
  }

  export interface CoordinateAudit {
    id: number;
    riskId: number | string;
    version: string;
    changeType: string;
    changeSummary: string;
    changedBy: string;
    snapshot: Record<string, unknown>;
    createdAt: string;
  }

  export interface PointDetail extends Point {
    coordinateHistory: CoordinateAudit[];
  }

  export interface CoordinateEntry {
    lat: number;
    lng: number;
    /** 坐标来源/补录原因，必填，写入变更记录 */
    changeSummary: string;
  }

  export interface CoordinateEntryResult extends Point {
    coordinateAudit: CoordinateAudit;
  }
}

/** 真实风险点分页查询（服务端筛选，分页与统计同源） */
export async function getRiskMapPoints(params: RiskMapApi.Query = {}) {
  return requestClient.get<RiskMapApi.PointResult>('/risk-control/map/points', {
    params,
  });
}

/** 真实风险详情（含坐标变更留痕） */
export async function getRiskMapPointDetail(id: number | string) {
  return requestClient.get<RiskMapApi.PointDetail>(
    `/risk-control/map/points/${id}`,
  );
}

/** 显式坐标补录：操作人由后端从登录态注入，原因必填并同事务留痕 */
export async function submitRiskCoordinates(
  id: number | string,
  data: RiskMapApi.CoordinateEntry,
) {
  return requestClient.post<RiskMapApi.CoordinateEntryResult>(
    `/risk-control/map/points/${id}/coordinates`,
    data,
  );
}
