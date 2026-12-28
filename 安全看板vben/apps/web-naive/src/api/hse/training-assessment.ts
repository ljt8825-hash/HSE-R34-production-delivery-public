/**
 * 培训考核 API（web-naive · LINE B）
 *
 * 规则端点沿用 /api/training-assessment/rules/*
 * 考试结果端点为 LINE B 新增：/api/training-assessment/exam-results/*
 * ⭐存储边界：考试结果独立存放于 assessment_records，与培训记录 training_records 分离；
 *   本 client 只做类型化封装，不在前端拼装/缓存第二份考试真源。
 */
import { requestClient } from '#/api/request';

const BASE = '/training-assessment';

export interface ExamResult {
  id: number;
  assessment_no: null | string;
  assessment_title: string;
  assessment_type: string;
  training_plan_id: null | number;
  training_record_id: null | number;
  assessment_date: null | string;
  employee_id: null | number;
  employee_name: null | string;
  employee_no: null | string;
  dept_id: null | number;
  dept_name: null | string;
  position: null | string;
  score: null | number;
  pass_score: null | number;
  is_pass: null | boolean;
  grade: null | string;
  assessor_id: null | number;
  assessor_name: null | string;
  retake_count: number;
  is_retake: boolean;
  status: string;
  remark: null | string;
  training_record_name?: null | string;
  training_record_date?: null | string;
  /** 创建人（服务端从认证态派生，创建后不再被修改覆盖） */
  created_by_id?: null | number;
  created_at?: null | string;
  updated_at?: null | string;
}

export interface ExamResultListParams {
  employee_id?: number | string;
  dept_id?: number | string;
  training_record_id?: number | string;
  training_plan_id?: number | string;
  assessment_type?: string;
  is_pass?: boolean | string;
  status?: string;
  date_from?: string;
  date_to?: string;
  keyword?: string;
  page?: number;
  pageSize?: number;
}

/** 筛选项（服务端词表真源：规则文件 + hse_org_unit） */
export interface ExamOptionType {
  code: string;
  label: string;
  defaultPassScore?: number;
}

export interface ExamOrgUnitOption {
  id: number;
  name: string;
  level: null | number;
  parentId: null | number;
}

export interface ExamResultOptions {
  examTypes: ExamOptionType[];
  statuses: string[];
  orgUnits: ExamOrgUnitOption[];
}

export interface ExamResultPage {
  rows: ExamResult[];
  total: number;
  pageNum: number;
  limitNum: number;
}

export interface ExamStats {
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  avgScore: null | number;
}

export interface ExamResultInput {
  assessment_title: string;
  assessment_no?: string;
  assessment_type?: string;
  training_plan_id?: null | number;
  training_record_id?: null | number;
  assessment_date?: null | string;
  employee_id?: null | number;
  employee_name?: null | string;
  employee_no?: null | string;
  dept_id?: null | number;
  dept_name?: null | string;
  position?: null | string;
  score?: null | number;
  pass_score?: null | number;
  is_pass?: boolean;
  grade?: null | string;
  assessor_id?: null | number;
  assessor_name?: null | string;
  retake_count?: number;
  is_retake?: boolean;
  status?: string;
  remark?: null | string;
}

/** 分页查询考试结果 */
export function listExamResults(params: ExamResultListParams = {}) {
  return requestClient.get<ExamResultPage>(`${BASE}/exam-results`, { params });
}

/**
 * 筛选项：考试类型词表 + 授权可选组织。
 * 词表与组织均取自服务端，前端不硬编码枚举（避免与 examService.EXAM_TYPES 分叉）。
 */
export function getExamResultOptions() {
  return requestClient.get<ExamResultOptions>(`${BASE}/exam-results/options`);
}

/** 考试结果统计 */
export function getExamStats(params: ExamResultListParams = {}) {
  return requestClient.get<ExamStats>(`${BASE}/exam-results/stats`, { params });
}

/** 按培训记录读取独立考试结果（仅通过 training_record_id 关联） */
export async function listExamResultsByTrainingRecord(trainingRecordId: number | string) {
  // 后端 service 返回 { rows }，此处统一解包为数组，避免调用方拿到包装对象
  const res = await requestClient.get<{ rows: ExamResult[] }>(
    `${BASE}/exam-results/training-record/${trainingRecordId}`,
  );
  return res?.rows ?? [];
}

/** 考试结果详情 */
export async function getExamResult(id: number | string) {
  const res = await requestClient.get<{ row: ExamResult }>(`${BASE}/exam-results/${id}`);
  return res?.row;
}

/** 新增考试结果 */
export async function createExamResult(data: ExamResultInput) {
  const res = await requestClient.post<{ row: ExamResult }>(`${BASE}/exam-results`, data);
  return res?.row;
}

/** 更新考试结果 */
export async function updateExamResult(id: number | string, data: Partial<ExamResultInput>) {
  const res = await requestClient.put<{ row: ExamResult }>(`${BASE}/exam-results/${id}`, data);
  return res?.row;
}

/** 删除考试结果（软删） */
export function deleteExamResult(id: number | string) {
  return requestClient.delete<{ id: number }>(`${BASE}/exam-results/${id}`);
}
