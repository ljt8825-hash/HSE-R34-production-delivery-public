/**
 * 告警中心 API（web-naive）
 *
 * 对应后端路由前缀: /hse/alerts
 * requestClient baseURL = /api，完整请求路径为 /api/hse/alerts/...
 */
import { requestClient } from '#/api/request';

export namespace AlertsApi {
  /** 告警级别 */
  export type AlertLevel = 'critical' | 'high' | 'medium' | 'low' | 'info';
  /** 告警状态 */
  export type AlertStatus = 'new' | 'processing' | 'resolved';

  export interface AlertItem {
    id: number;
    title: string;
    description: string;
    level: AlertLevel;
    status: AlertStatus;
    /**
     * 隐患统一状态机标准态（FIX-01 新增）。
     * 告警「处置」只把隐患推进到 processing / pending_review，
     * 只有 closed 才是隐患的正式关闭。
     */
    hazardStatus?: 'closed' | 'discovered' | 'pending_review' | 'processing';
    source: string;
    sourceId: string;
    location?: string;
    occurredAt: string;
    resolvedAt?: string;
    handler?: string;
    remark?: string;
  }

  export interface AlertListParams {
    page?: number;
    pageSize?: number;
    level?: string;
    status?: string;
    keyword?: string;
    startDate?: string;
    endDate?: string;
  }

  export interface AlertListResult {
    list: AlertItem[];
    total: number;
  }

  export interface AlertStats {
    total: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
    newCount: number;
    processingCount: number;
    /** 待复查条数（已处置但未正式关闭） */
    pendingReviewCount?: number;
    /** 已关闭（隐患正式 closed）条数 */
    resolvedCount: number;
  }

  /** 批量处置结果（逐条） */
  export interface BatchResolveResult {
    total: number;
    succeeded: number;
    failed: number;
    results: Array<{
      id: number;
      ok: boolean;
      code?: number;
      message?: string;
      hazardStatus?: string;
    }>;
  }

  export interface BatchResolveParams {
    ids: number[];
    remark?: string;
    handler?: string;
  }
}

/** 告警列表 */
export async function getAlertList(params: AlertsApi.AlertListParams) {
  return requestClient.get<AlertsApi.AlertListResult>('/hse/alerts', { params });
}

/** 告警统计 */
export async function getAlertStats() {
  return requestClient.get<AlertsApi.AlertStats>('/hse/alerts/stats');
}

/** 告警详情 */
export async function getAlertDetail(id: number) {
  return requestClient.get<AlertsApi.AlertItem>(`/hse/alerts/${id}`);
}

/**
 * 告警「处置」：隐患整改提交（discovered → processing）。
 * 走统一隐患状态机，不是直接改状态。
 */
export async function processAlert(id: number, data: { remark?: string } = {}) {
  return requestClient.post(`/hse/alerts/${id}/process`, data);
}

/**
 * 告警「处置完成」：隐患提交复查（processing → pending_review）。
 * 注意：**不会关闭隐患**；正式关闭需复查合格后由具备 hse:hazard:close 权限的人执行。
 */
export async function resolveAlert(
  id: number,
  data: { remark?: string; handler?: string },
) {
  return requestClient.post(`/hse/alerts/${id}/resolve`, data);
}

/** 批量处置完成（逐条走统一状态机，逐条返回结果） */
export async function batchResolveAlerts(params: AlertsApi.BatchResolveParams) {
  return requestClient.post('/hse/alerts/batch-resolve', params);
}

/**
 * 导出告警列表（CSV）。
 * 使用 requestClient.download() 正确返回 Blob，调用方需使用 async/await。
 */
export async function exportAlerts(params?: AlertsApi.AlertListParams) {
  return requestClient.download('/hse/alerts/export', { params });
}
