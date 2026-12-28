/**
 * 检查管理中心 API 适配层（B线 · 检查管理业务建设）
 *
 * 后端契约（既有能力，非本线新建）：
 *   server/routes/hse-employee/inspection-center.js（挂载于 /api/hse/employee）
 *   → controllers/hse-inspection-center.js（薄 handler）→ services/inspectionCenterService.js
 *
 * 响应约定（utils/commonResponse.js，camelCase:true）：
 *   列表  → { code:0, data:{ list, total, page, pageSize } }
 *   详情  → { code:0, data:{...row} }
 *   stats → { code:0, data:{ total, ... } }
 *   错误  → { code:-1/-2/-3, message }
 *
 * 业务边界：
 *   - 隐患记录走 hazard_record 既有状态机（open/in_progress/pending_review/closed/rejected），
 *     本层仅查询与关联，不另造隐患状态机。
 *   - 检查记录 result=fail 且 is_hazard_detected=true 时由后端在事务内自动创建隐患。
 */
import { requestClient } from '#/api/request';

export namespace InspectionCenterApi {
  /** 检查计划行（camelCase，后端 buildListResponse 已转换） */
  export interface InspectionPlanRow {
    id: number;
    planName: string;
    planCode: string;
    planType: string;
    planCategory: string | null;
    description: string | null;
    scopeDescription: string | null;
    inspectionItems: string[] | null;
    frequency: string;
    frequencyInterval: number;
    startDate: string;
    endDate: string | null;
    nextInspectionDate: string | null;
    responsibleId: number;
    responsibleName: string | null;
    assigneeIds: number[] | null;
    departmentId: number | null;
    departmentName: string | null;
    positionId: number | null;
    isActive: boolean;
    approvalRequired: boolean;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
  }

  /** 检查任务行 */
  export interface InspectionTaskRow {
    id: number;
    planId: number;
    planName: string | null;
    taskName: string;
    taskCode: string;
    assigneeId: number;
    assigneeName: string | null;
    inspectors: string[] | null;
    scheduledDate: string;
    dueDate: string | null;
    status: string;
    priority: string;
    progress: number;
    /** 后端 jsonb：可能是字符串数组或 { item_name/name, required } 对象数组 */
    inspectionItems: Array<Record<string, any> | string> | null;
    actualStartTime: string | null;
    actualEndTime: string | null;
    resultSummary: string | null;
    completedItemsCount: number | null;
    totalItemsCount: number | null;
    hazardsFoundCount: number | null;
    approvalStatus: string | null;
    createdAt: string;
    updatedAt: string;
  }

  /** 检查记录行 */
  export interface InspectionRecordRow {
    id: number;
    taskId: number;
    taskName?: string | null;
    planId: number | null;
    employeeId: number;
    employeeName?: string | null;
    inspectionTime: string;
    inspectionLocation: string | null;
    itemName: string;
    itemCategory: string | null;
    itemCode: string | null;
    result: string;
    comment: string | null;
    photos: string[] | null;
    attachments: string[] | null;
    isHazardDetected: boolean;
    hazardRecordId: number | null;
    /** C线02：检查记录关联隐患的编号与当前整改状态（后端 JOIN hazard_record 返回） */
    linkedHazardCode?: string | null;
    linkedHazardStatus?: string | null;
    linkedHazardClosed?: boolean | null;
    /** USABILITY-03-B：hazard_record_id 非空但隐患已被删除（历史脏数据），不自动修复 */
    linkedHazardMissing?: boolean | null;
    createdAt: string;
  }

  /** 检查发现的隐患记录行（hazard_record 既有状态机） */
  export interface HazardRecordRow {
    id: number;
    hazardCode: string;
    taskId: number | null;
    recordId: number | null;
    employeeId: number;
    employeeName?: string | null;
    hazardLevel: string;
    hazardCategory: string | null;
    description: string;
    location: string | null;
    responsibleId: number;
    responsibleName?: string | null;
    deadlineDate: string | null;
    status: string;
    reviewStatus: string | null;
    isClosed: boolean;
    sourceType: string | null;
    sourceId?: number | null;
    /** USABILITY-03-B：来源检查记录（JOIN inspection_record 返回） */
    sourceItemName?: string | null;
    sourceInspectionTime?: string | null;
    sourceInspectionLocation?: string | null;
    /** 来源检查记录已被删除（历史脏数据），明确提示，不伪造修复 */
    sourceRecordMissing?: boolean | null;
    createdAt: string;
  }

  export interface PlanListParams {
    page?: number;
    pageSize?: number;
    plan_type?: string;
    plan_category?: string;
    is_active?: string;
    keyword?: string;
  }

  export interface TaskListParams {
    page?: number;
    pageSize?: number;
    plan_id?: number | string;
    status?: string;
    priority?: string;
    keyword?: string;
    scheduled_date_from?: string;
    scheduled_date_to?: string;
  }

  export interface RecordListParams {
    page?: number;
    pageSize?: number;
    task_id?: number | string;
    result?: string;
    is_hazard_detected?: string;
  }

  export interface HazardListParams {
    page?: number;
    pageSize?: number;
    taskId?: number | string;
    status?: string;
    hazardLevel?: string;
    keyword?: string;
  }

  export interface PageResult<T> {
    list: T[];
    total: number;
    page: number;
    pageSize: number;
  }

  export interface PlanStats {
    total: number;
    active: number;
    routine: number;
    special: number;
    byCategory: Array<{ planCategory: string; count: number }>;
  }

  export interface TaskStats {
    total: number;
    pending: number;
    inProgress: number;
    completed: number;
    overdue: number;
    byPriority: Array<{ priority: string; count: number }>;
  }

  export interface RecordStats {
    total: number;
    passed: number;
    failed: number;
    pending: number;
    hazardsFound: number;
    byCategory: Array<{ itemCategory: string; count: number }>;
  }

  export interface HazardStats {
    total: number;
    openCount: number;
    inProgress: number;
    closed: number;
    overdue: number;
    byLevel: Array<{ hazardLevel: string; count: number }>;
  }

  // ⚠️ 提交载荷契约：controllers/hse-inspection-center.js 将 req.body 直传
  // services/inspectionCenterService.js（snake_case 解构），故提交字段用 snake_case；
  // 响应侧 buildListResponse/buildDetailResponse 已做 camelCase 转换。
  /** 新建/更新检查计划载荷（snake_case） */
  export interface PlanPayload {
    plan_name: string;
    plan_code: string;
    plan_type?: string;
    plan_category?: string;
    description?: string;
    frequency?: string;
    frequency_interval?: number;
    start_date: string;
    end_date?: string;
    next_inspection_date?: string;
    responsible_id: number;
    department_id?: number | null;
    remark?: string;
  }

  /** 新建检查任务载荷（snake_case） */
  export interface TaskPayload {
    plan_id: number;
    task_name: string;
    task_code: string;
    assignee_id: number;
    scheduled_date: string;
    due_date?: string;
    priority?: string;
    inspection_items?: string[];
  }

  /** 录入检查记录载荷（snake_case） */
  export interface RecordPayload {
    task_id: number;
    plan_id?: number;
    employee_id: number;
    inspection_time: string;
    inspection_location?: string;
    item_name: string;
    item_category?: string;
    result: string;
    comment?: string;
    is_hazard_detected?: boolean;
    /** 勾选“发现问题”时，隐患整改责任单位/责任人/期限（缺省将无法进入可整改闭环） */
    hazard_level?: string;
    hazard_department_id?: number;
    hazard_responsible_id?: number;
    hazard_deadline?: string;
  }

  /** 从检查记录创建并关联隐患（inspection-center 正式路径，snake_case） */
  export interface LinkHazardPayload {
    record_id: number;
    hazard_level: string;
    description: string;
    location?: string;
    responsible_id: number;
    deadline_date: string;
  }

  /** 整改提交（hazard_record 既有状态机） */
  export interface RectifyPayload {
    corrective_actions?: string[];
    actual_completion_date?: string;
  }

  /** 复核（passed → 关闭；failed → 退回整改中） */
  export interface ReviewPayload {
    review_status: 'failed' | 'passed';
    review_comment?: string;
  }
}

function unwrap<T>(res: T): T {
  // requestClient 响应拦截器已按 code===0 放行并返回 data（与既有 hse api 层一致）。
  // 参数声明为 T 而不是 any，避免 `.then(unwrap)` 因泛型无法推断退化为 unknown。
  return res;
}

// ============================================================
// 一、检查计划
// ============================================================

export function getPlanList(params: InspectionCenterApi.PlanListParams) {
  return requestClient.get<InspectionCenterApi.PageResult<InspectionCenterApi.InspectionPlanRow>>(
    '/hse/employee/inspection-plans',
    { params },
  ).then(unwrap);
}

export function getPlanStats() {
  return requestClient.get<InspectionCenterApi.PlanStats>(
    '/hse/employee/inspection-plans/stats',
  ).then(unwrap);
}

export function getPlanDetail(id: number | string) {
  return requestClient.get<InspectionCenterApi.InspectionPlanRow>(
    `/hse/employee/inspection-plans/${id}`,
  ).then(unwrap);
}

export function createPlan(payload: InspectionCenterApi.PlanPayload) {
  return requestClient.post<InspectionCenterApi.InspectionPlanRow>(
    '/hse/employee/inspection-plans',
    payload,
  ).then(unwrap);
}

export function updatePlan(id: number | string, payload: Partial<InspectionCenterApi.PlanPayload>) {
  return requestClient.put<InspectionCenterApi.InspectionPlanRow>(
    `/hse/employee/inspection-plans/${id}`,
    payload,
  ).then(unwrap);
}

export function deletePlan(id: number | string) {
  return requestClient.delete(`/hse/employee/inspection-plans/${id}`).then(unwrap);
}

export function generatePlanTasks(id: number | string) {
  return requestClient.post<{ row: InspectionCenterApi.InspectionTaskRow }>(
    `/hse/employee/inspection-plans/${id}/generate-tasks`,
  ).then(unwrap);
}

// ============================================================
// 二、检查任务
// ============================================================

export function getTaskList(params: InspectionCenterApi.TaskListParams) {
  return requestClient.get<InspectionCenterApi.PageResult<InspectionCenterApi.InspectionTaskRow>>(
    '/hse/employee/inspection-tasks',
    { params },
  ).then(unwrap);
}

export function getTaskStats() {
  return requestClient.get<InspectionCenterApi.TaskStats>(
    '/hse/employee/inspection-tasks/stats',
  ).then(unwrap);
}

export function getTaskDetail(id: number | string) {
  return requestClient.get<InspectionCenterApi.InspectionTaskRow>(
    `/hse/employee/inspection-tasks/${id}`,
  ).then(unwrap);
}

export function createTask(payload: InspectionCenterApi.TaskPayload) {
  return requestClient.post<InspectionCenterApi.InspectionTaskRow>(
    '/hse/employee/inspection-tasks',
    payload,
  ).then(unwrap);
}

export function startTask(id: number | string) {
  return requestClient.put(`/hse/employee/inspection-tasks/${id}/start`).then(unwrap);
}

export function completeTask(id: number | string, resultSummary?: string) {
  return requestClient.put(
    `/hse/employee/inspection-tasks/${id}/complete`,
    { result_summary: resultSummary },
  ).then(unwrap);
}

// ============================================================
// 三、检查记录
// ============================================================

export function getRecordList(params: InspectionCenterApi.RecordListParams) {
  return requestClient.get<InspectionCenterApi.PageResult<InspectionCenterApi.InspectionRecordRow>>(
    '/hse/employee/inspection-records',
    { params },
  ).then(unwrap);
}

export function getRecordStats() {
  return requestClient.get<InspectionCenterApi.RecordStats>(
    '/hse/employee/inspection-records/stats',
  ).then(unwrap);
}

export function getRecordsByTask(taskId: number | string) {
  return requestClient.get<InspectionCenterApi.InspectionRecordRow[]>(
    `/hse/employee/inspection-records/task/${taskId}`,
  ).then(unwrap);
}

export function createRecord(payload: InspectionCenterApi.RecordPayload) {
  return requestClient.post<InspectionCenterApi.InspectionRecordRow>(
    '/hse/employee/inspection-records',
    payload,
  ).then(unwrap);
}

// ============================================================
// 四、检查发现的隐患（hazard_record 既有状态机，仅查询）
// ============================================================

export function getHazardsByTask(taskId: number | string) {
  return requestClient.get<InspectionCenterApi.HazardRecordRow[]>(
    `/hse/employee/hazard-records/task/${taskId}`,
  ).then(unwrap);
}

/** W4：检查隐患是否已进入正式隐患管理（hazards + hazardService 状态机） */
export interface FormalHazardLink {
  hazardRecordId: number;
  hazardCode: string;
  recordId: number;
  linkMode: 'columns' | 'hazard_source_marker';
  linked: boolean;
  formalHazard: null | {
    id: number;
    no: number | null;
    status: string;
    reviewResult: string | null;
    isResolved: boolean;
  };
}

export function getFormalHazardForRecord(id: number | string) {
  return requestClient.get<FormalHazardLink>(
    `/hse/employee/hazard-records/${id}/formal-hazard`,
  ).then(unwrap);
}

/** W4：把检查隐患同步为正式隐患（幂等，后端禁止重复创建） */
export function linkFormalHazardFromRecord(id: number | string) {
  return requestClient.post<{ formalHazard: NonNullable<FormalHazardLink['formalHazard']> }>(
    `/hse/employee/hazard-records/${id}/formal-hazard`,
  ).then(unwrap);
}

export function getHazardStats() {
  return requestClient.get<InspectionCenterApi.HazardStats>(
    '/hse/employee/hazard-records/stats',
  ).then(unwrap);
}

/**
 * 从检查记录创建并关联隐患（inspection-center 正式路径）。
 * 同一检查记录已关联隐患时后端返回 code=-4 + 明确提示，不会生成第二条隐患。
 */
export function linkHazardFromRecord(payload: InspectionCenterApi.LinkHazardPayload) {
  return requestClient.post<InspectionCenterApi.HazardRecordRow>(
    '/hse/employee/hazard-records/from-inspection',
    payload,
  ).then(unwrap);
}

/** 提交整改（production 仅可提交本人负责的隐患，后端校验失败返回 403） */
export function completeHazardRecord(id: number | string, payload: InspectionCenterApi.RectifyPayload) {
  return requestClient.put<InspectionCenterApi.HazardRecordRow>(
    `/hse/employee/hazard-records/${id}/complete`,
    payload,
  ).then(unwrap);
}

/** 复核（仅待复核状态可复核；passed → 关闭，failed → 退回整改中） */
export function reviewHazardRecord(id: number | string, payload: InspectionCenterApi.ReviewPayload) {
  return requestClient.put<InspectionCenterApi.HazardRecordRow>(
    `/hse/employee/hazard-records/${id}/review`,
    payload,
  ).then(unwrap);
}

/** 正式关闭（必须已通过复核） */
export function closeHazardRecord(id: number | string, payload: { close_note?: string } = {}) {
  return requestClient.put<InspectionCenterApi.HazardRecordRow>(
    `/hse/employee/hazard-records/${id}/close`,
    payload,
  ).then(unwrap);
}
