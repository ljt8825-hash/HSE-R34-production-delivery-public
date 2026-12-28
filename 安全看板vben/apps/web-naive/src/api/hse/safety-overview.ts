/**
 * 安全总览聚合 API（HSE-SAFETY-OVERVIEW-REAL-IMPLEMENTATION-01）
 * 后端：GET /api/hse/safety-overview/summary（只读，requireRole admin/safety_manager）
 * 语义契约：
 *   - 域状态 ok / schema_missing（暂不可用，非 0）/ error（真实故障上浮）；
 *   - 累计（cumulative）与本期（period）分字段返回，不混用；
 *   - targets 域 configured/unconfigured 语义来自 FIX-01 降级契约，未配置不伪造目标值。
 */
import { requestClient } from '#/api/request';

const BASE = '/hse/safety-overview';

export namespace SafetyOverviewApi {
  /** 单域降级状态 */
  export type DomainStatus = 'ok' | 'schema_missing' | 'error';

  export interface DomainBase {
    status: DomainStatus;
    reason?: string;
    message?: string;
    source?: string;
    sourceNote?: string;
  }

  export interface HazardDomain extends DomainBase {
    cumulative?: {
      total: number;
      open: number;
      closed: number;
      overdue: number;
      orgAttributed: number;
      orgUnattributed: number;
    };
    period?: { count: number };
    byLevel?: Record<string, number>;
  }

  export interface HazardRecordDomain extends DomainBase {
    cumulative?: {
      total: number;
      open: number;
      processing: number;
      reviewPending: number;
      reviewRejected: number;
      closed: number;
    };
    period?: { count: number };
  }

  export interface RectificationDomain extends DomainBase {
    cumulative?: {
      total: number;
      overdue: number;
      completed: number;
      reviewRecords: number;
    };
    period?: { count: number };
    byStatus?: Record<string, number>;
  }

  export interface InspectionDomain extends DomainBase {
    cumulative?: {
      total: number;
      needRectification: number;
      noRectification: number;
    };
    period?: { count: number };
  }

  export interface ViolationDomain extends DomainBase {
    cumulative?: { total: number };
    period?: { count: number };
    statusBreakdown?: Record<string, number>;
    byLevel?: Record<string, number>;
  }

  export interface TrainingDomain extends DomainBase {
    cumulative?: {
      planTotal: number;
      recordTotal: number;
      totalHours: number;
      coveredEmployees: number;
    };
    period?: { count: number };
    plansByStatus?: Record<string, number>;
  }

  export interface AccidentDomain extends DomainBase {
    cumulative?: { total: number };
    period?: { count: number };
    statusBreakdown?: Record<string, number>;
  }

  export interface TargetIndicator {
    key: string;
    name: string;
    unit: string | null;
    category: string | null;
    targetValue: number;
  }

  export interface TargetsDomain extends DomainBase {
    targetStatus?: 'configured' | 'unconfigured';
    version?: {
      id: number;
      contractNo: string;
      title: string;
      version: string;
      status: string;
      contractType: string;
      periodYear: number | null;
      orgUnitId: number | null;
      department: string | null;
      township: string | null;
      effectiveDate: string | null;
    } | null;
    allVersionsCount?: number;
    indicators?: TargetIndicator[];
  }

  export interface OrgUnit {
    id: number;
    name: string;
    type: string;
    parentId: number | null;
  }

  export interface OrgDomain extends DomainBase {
    counts?: Record<string, number>;
    units?: OrgUnit[];
  }

  export interface SummaryData {
    meta: {
      period: {
        year: number;
        month: number | null;
        label: string;
        rangeStart: string;
        rangeEnd: string;
      };
      generatedAt: string;
      scope: string;
      scopeNote: string;
    };
    domains: {
      hazard: HazardDomain;
      hazardRecord: HazardRecordDomain;
      rectification: RectificationDomain;
      inspection: InspectionDomain;
      violation: ViolationDomain;
      training: TrainingDomain;
      accident: AccidentDomain;
      targets: TargetsDomain;
      org: OrgDomain;
    };
    integrity: {
      domainsOk: number;
      domainsSchemaMissing: number;
      domainsError: number;
    };
  }

  export interface SummaryParams {
    year?: number;
    month?: number;
  }

  /** 安全总览聚合统计（只读） */
  export function getSummary(params: SummaryParams = {}) {
    return requestClient.get<SummaryData>(`${BASE}/summary`, { params });
  }
}
