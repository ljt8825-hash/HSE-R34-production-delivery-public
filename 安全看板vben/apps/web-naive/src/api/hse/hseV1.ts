/**
 * HSE-R04-P05 WP-E / P06 WP-C：PC 管理后台统一底座（v1）只读 API
 *
 * 对应后端路由: server/routes/hseV1AdminRead.js
 * 路由前缀: /hse/v1；requestClient baseURL = /api，完整请求路径为 /api/hse/v1/...
 * - 与移动端 /api/mobile/v1 同源 Repository（training_activity_records / r04_grid_inspection_records /
 *   r04_three_violation_records / legacy hazards）
 * - 仅 admin / hse_manager 可访问（服务端 requireRole 双保险，前端隐藏不构成授权）
 * - 响应契约：后端返回 `{ ok: true, code: 0, data }`，Vben defaultResponseInterceptor 解包后此处直接拿到 `data`；
 *   非 2xx 错误被 requestClient 归一抛出后端响应体（如 `{ success:false, code:403, message }` 或 `{ ok:false, errorCode, message }`）。
 * - 只读基线 + HSE-R05 WP-D 审核写封装：培训审核 POST /hse/v1/training/activities/:id/review
 *   （服务端 C-03 / 功能开关 fail-closed 时返回 403 WRITE_ENDPOINT_BLOCKED，并发/版本冲突返回 409）；
 *   另封装总览统计 GET /hse/v1/stats/overview 与巡查详情 GET /hse/v1/patrol/records/:id（未部署时 404 如实上抛）。
 */
import { requestClient } from '#/api/request';

export namespace HseV1Api {
  export interface TrainingActivityRow {
    id: number;
    kind: string; // weekly_meeting / daily_training / monthly_training / sancha
    record_no?: string;
    activity_kind?: string;
    train_date?: string;
    town?: string;
    review_status?: string;
    submitter_name?: string;
    month?: string;
    state_code?: string;
    version?: number;
    [key: string]: any;
  }

  export interface TrainingReviewBody {
    decision: 'approved' | 'rejected';
    expectedVersion?: number;
    comment?: string;
  }

  export interface OverviewStats {
    trainingTotal?: number;
    trainingPendingReview?: number;
    trainingApproved?: number;
    trainingRejected?: number;
    patrolTotal?: number;
    hazardTotal?: number;
    hazardSource?: string;
    legacyHazards?: number;
    [key: string]: any;
  }

  export interface HazardRow {
    id: number;
    description?: string;
    hazard_date?: string;
    hazard_type?: string;
    location?: string;
    risk_level?: string;
    status: 'discovered' | 'processing' | 'pending_review' | 'closed';
    source?: string;
    [key: string]: any;
  }

  export interface PatrolRecordRow {
    id: number;
    client_request_id?: string;
    township_code?: string;
    inspector_employee_id?: number;
    inspected_at?: string;
    content?: string;
    created_at?: string;
    [key: string]: any;
  }

  export interface ThreeViolationRow {
    id: number;
    client_request_id?: string;
    township_code?: string;
    occurred_at?: string;
    driver_id?: number | null;
    vehicle_id?: number | null;
    violator_employee_id?: number | null;
    review_status?: string;
    created_at?: string;
    driver_name?: string | null;
    driver_employee_code?: string | null;
    violator_name?: string | null;
    violator_employee_code?: string | null;
    source?: string;
    [key: string]: any;
  }

  export interface PagedData<T> {
    rows: T[];
    total?: number;
    page?: number;
    pageSize?: number;
    source?: string;
  }

  /** 巡查列表：Repository 不返回 total（后端如实返回 null），前端用 page/hasMore 翻页，不伪造 total */
  export interface PatrolPageData {
    rows: PatrolRecordRow[];
    total: null;
    hasMore: boolean;
    page: number;
    pageSize: number;
    source?: string;
  }
}

/** 培训台账页「统一底座活动明细」面板：培训/周例会/三检活动（真实 PG，P05 已有） */
export function getHseV1TrainingActivities(params?: {
  page?: number;
  pageSize?: number;
  kind?: string;
  from?: string;
  to?: string;
}) {
  return requestClient.get<HseV1Api.PagedData<HseV1Api.TrainingActivityRow>>(
    '/hse/v1/training/activities',
    { params },
  );
}

/** 隐患台账只读（legacy hazards，主表裁决 BLOCKED_BUSINESS_DECISION） */
export function getHseV1HazardList(params?: {
  page?: number;
  pageSize?: number;
  status?: string;
  from?: string;
  to?: string;
}) {
  return requestClient.get<HseV1Api.PagedData<HseV1Api.HazardRow>>(
    '/hse/v1/hazard/list',
    { params },
  );
}

/** 隐患详情（返回 data：含 source 标注的隐患行） */
export function getHseV1HazardDetail(id: number) {
  return requestClient.get<HseV1Api.HazardRow>(`/hse/v1/hazard/${id}`);
}

/** 巡查记录只读列表（r04_grid_inspection_records；支持 page/pageSize/from/to/townshipCode 过滤） */
export function getHseV1PatrolRecords(params?: {
  page?: number;
  pageSize?: number;
  townshipCode?: string;
  from?: string;
  to?: string;
}) {
  return requestClient.get<HseV1Api.PatrolPageData>(
    '/hse/v1/patrol/records',
    { params },
  );
}

/** 三违台账只读列表（r04_three_violation_records + employee 关联姓名） */
export function getHseV1ThreeViolationList(params?: {
  page?: number;
  pageSize?: number;
  reviewStatus?: string;
  townshipCode?: string;
  from?: string;
  to?: string;
  driverId?: number;
  violatorEmployeeId?: number;
}) {
  return requestClient.get<HseV1Api.PagedData<HseV1Api.ThreeViolationRow>>(
    '/hse/v1/three-violations',
    { params },
  );
}

/** 三违详情（返回 data：单条三违记录含关联姓名） */
export function getHseV1ThreeViolationDetail(id: number) {
  return requestClient.get<HseV1Api.ThreeViolationRow>(`/hse/v1/three-violations/${id}`);
}

/**
 * 培训活动审核（HSE-R05 WP-D）。
 * 请求契约：POST /api/hse/v1/training/activities/:id/review
 *   body = { decision: 'approved' | 'rejected', expectedVersion?: number (取自 row.version), comment?: string }
 * 响应契约：{ ok: true, code: 0, data: ... }（经 requestClient 解包返回 data）。
 * 写门禁 403 WRITE_ENDPOINT_BLOCKED 或并发/版本冲突 409 原样抛出，由页面如实提示并刷新。
 */
export function reviewTrainingActivityV1(
  id: number | string,
  body: HseV1Api.TrainingReviewBody,
) {
  return requestClient.post<Record<string, any>>(
    `/hse/v1/training/activities/${encodeURIComponent(String(id))}/review`,
    {
      decision: body.decision,
      ...(body.expectedVersion !== undefined ? { expectedVersion: body.expectedVersion } : {}),
      comment: body.comment ?? '',
    },
  );
}

/** 统一底座总览统计（GET /api/hse/v1/stats/overview；未部署时 404 如实抛出） */
export function getHseOverviewStatsV1() {
  return requestClient.get<HseV1Api.OverviewStats>('/hse/v1/stats/overview');
}

/** 巡查记录详情（GET /api/hse/v1/patrol/records/:id；未挂载时 404 如实抛出） */
export function getPatrolRecordDetailV1(id: number | string) {
  return requestClient.get<HseV1Api.PatrolRecordRow>(
    `/hse/v1/patrol/records/${encodeURIComponent(String(id))}`,
  );
}
