/**
 * 专项检查 API（web-naive · G 线 SPECIAL-INSPECTION）
 *
 * ⭐业务边界：专项检查 = inspection_plan.plan_type='special' 的检查计划及其派生
 * 任务/记录。写操作复用既有检查中心契约（/hse/employee/inspection-*），
 * 本文件仅做类型化封装；统计与详情聚合走专项只读端点。
 */
import { requestClient } from '#/api/request';

const BASE = '/hse/employee';

/** 专项检查总览统计 */
export interface SpecialOverview {
  plans: { total: number; active: number };
  tasks: {
    total: number;
    pending: number;
    inProgress?: number;
    in_progress?: number;
    completed: number;
    overdue: number;
  };
  records: { total: number; passed: number; failed: number; hazardsDetected: number };
  /** D04：专项关联隐患（状态口径沿用隐患治理域） */
  hazards: {
    linked: number;
    byStatus?: Record<string, number>;
    rectifying?: number;
    rectified?: number;
    rejected?: number;
    unclassified?: number;
  };
  byDepartment: { departmentName: string; planCount: number }[];
  byCategory: { category: string; count: number }[];
  byMonth: { month: string; count: number }[];
}

/** 专项计划（inspection_plan 行，camelCase） */
export interface SpecialPlan {
  id: number;
  planName: string;
  planCode: string;
  planType: string;
  planCategory?: null | string;
  description?: null | string;
  scopeDescription?: null | string;
  frequency?: null | string;
  startDate?: null | string;
  endDate?: null | string;
  nextInspectionDate?: null | string;
  responsibleId?: null | number;
  responsibleName?: null | string;
  departmentId?: null | number;
  departmentName?: null | string;
  isActive?: boolean;
  remark?: null | string;
  createdAt?: null | string;
}

/** 专项任务（inspection_task 行） */
export interface SpecialTask {
  id: number;
  planId: number;
  taskName: string;
  taskCode: string;
  assigneeId?: null | number;
  assigneeName?: null | string;
  scheduledDate?: null | string;
  dueDate?: null | string;
  status: string;
  priority?: null | string;
  progress?: null | number;
  actualStartTime?: null | string;
  actualEndTime?: null | string;
  resultSummary?: null | string;
  completedItemsCount?: null | number;
  totalItemsCount?: null | number;
  hazardsFoundCount?: null | number;
}

/** 专项检查记录（inspection_record 行 + 隐患关联信息） */
export interface SpecialRecord {
  id: number;
  taskId?: null | number;
  planId?: null | number;
  employeeId?: null | number;
  inspectionTime?: null | string;
  inspectionLocation?: null | string;
  itemName: string;
  itemCategory?: null | string;
  result: string;
  comment?: null | string;
  isHazardDetected?: boolean;
  hazardRecordId?: null | number;
  linkedHazardCode?: null | string;
  linkedHazardStatus?: null | string;
}

/** 专项计划详情聚合 */
export interface SpecialPlanDetail {
  plan: SpecialPlan;
  tasks: SpecialTask[];
  records: SpecialRecord[];
}

/** 专项检查总览统计（只读聚合） */
export function getSpecialOverview() {
  return requestClient.get<SpecialOverview>(`${BASE}/special-inspection/overview`);
}

/** 专项计划详情聚合（非专项类型后端拒绝） */
export function getSpecialPlanDetail(id: number | string) {
  return requestClient.get<SpecialPlanDetail>(`${BASE}/special-inspection/plans/${id}`);
}

/** 创建检查计划（专项检查固定 plan_type='special'，由调用方锁定；入参按后端契约 snake_case） */
export function createSpecialPlan(data: {
  plan_name: string;
  plan_code: string;
  plan_category?: null | string;
  description?: null | string;
  scope_description?: null | string;
  frequency?: string;
  start_date: string;
  end_date?: null | string;
  responsible_id: number;
  department_id?: null | number;
  inspection_items?: { name: string; category?: null | string }[];
}) {
  return requestClient.post<SpecialPlan>(`${BASE}/inspection-plans`, {
    ...data,
    plan_type: 'special',
  });
}

/** 更新专项计划（入参按后端契约 snake_case） */
export function updateSpecialPlan(
  id: number,
  data: Partial<{
    description: null | string;
    end_date: null | string;
    is_active: boolean;
    plan_category: null | string;
    plan_name: string;
    remark: null | string;
    scope_description: null | string;
  }>,
) {
  return requestClient.put<SpecialPlan>(`${BASE}/inspection-plans/${id}`, data);
}

/** 删除专项计划（软删） */
export function deleteSpecialPlan(id: number) {
  return requestClient.delete(`${BASE}/inspection-plans/${id}`);
}

/** 由专项计划生成检查任务 */
export function generateSpecialTask(planId: number | string) {
  return requestClient.post<SpecialTask>(
    `${BASE}/inspection-plans/${planId}/generate-tasks`,
  );
}

/** 任务开始 */
export function startInspectionTask(id: number | string) {
  return requestClient.put(`${BASE}/inspection-tasks/${id}/start`);
}

/** 任务完成（入参按后端契约 snake_case） */
export function completeInspectionTask(id: number | string, resultSummary?: string) {
  return requestClient.put(`${BASE}/inspection-tasks/${id}/complete`, {
    result_summary: resultSummary,
  });
}

/** 新增检查记录（fail + 发现问题 → 后端自动建立隐患治理关联；入参按后端契约 snake_case） */
export function createInspectionRecord(data: {
  task_id: number;
  plan_id?: number;
  employee_id: number;
  inspection_time: string;
  inspection_location?: null | string;
  item_name: string;
  item_category?: null | string;
  result: string;
  comment?: null | string;
  is_hazard_detected?: boolean;
  /** D03：问题转隐患时的等级/责任单位/责任人/整改期限（由业务指定，不默认检查人） */
  hazard_level?: string;
  hazard_department_id?: null | number;
  hazard_responsible_id?: null | number;
  hazard_deadline?: null | string;
}) {
  return requestClient.post<SpecialRecord>(`${BASE}/inspection-records`, data);
}
