/**
 * 检查管理页共享映射与工具（B线）
 * 枚举取值与后端 services/inspectionCenterService.js 的 VALID_* 常量逐字对齐。
 */
import type { HseStatusType } from '#/components/hse';

export const PLAN_TYPE_LABELS: Record<string, string> = {
  routine: '例行检查',
  periodic: '周期检查',
  special: '专项检查',
  audit: '审核检查',
  external: '外部检查',
  emergency: '应急检查',
};

export const PLAN_FREQUENCY_LABELS: Record<string, string> = {
  once: '单次',
  daily: '每日',
  weekly: '每周',
  monthly: '每月',
  quarterly: '每季度',
  yearly: '每年',
};

export const TASK_STATUS_LABELS: Record<string, string> = {
  pending: '待开始',
  in_progress: '进行中',
  completed: '已完成',
  cancelled: '已取消',
  overdue: '已逾期',
};

export const TASK_STATUS_TYPES: Record<string, HseStatusType> = {
  pending: 'info',
  in_progress: 'warning',
  completed: 'success',
  cancelled: 'neutral',
  overdue: 'danger',
};

export const TASK_PRIORITY_LABELS: Record<string, string> = {
  low: '低',
  normal: '普通',
  high: '高',
  urgent: '紧急',
};

export const TASK_PRIORITY_TYPES: Record<string, HseStatusType> = {
  low: 'neutral',
  normal: 'info',
  high: 'warning',
  urgent: 'danger',
};

export const RECORD_RESULT_LABELS: Record<string, string> = {
  pass: '合格',
  fail: '不合格',
  pending: '待定',
  not_applicable: '不适用',
};

export const RECORD_RESULT_TYPES: Record<string, HseStatusType> = {
  pass: 'success',
  fail: 'danger',
  pending: 'warning',
  not_applicable: 'neutral',
};

export const HAZARD_STATUS_LABELS: Record<string, string> = {
  discovered: '待处理',
  open: '待处理',
  confirmed: '已确认',
  in_progress: '整改中',
  processing: '整改中',
  pending_review: '待复核',
  closed: '已关闭',
  rejected: '已驳回',
};

export const HAZARD_STATUS_TYPES: Record<string, HseStatusType> = {
  discovered: 'danger',
  open: 'danger',
  confirmed: 'warning',
  in_progress: 'warning',
  processing: 'warning',
  pending_review: 'info',
  closed: 'success',
  rejected: 'neutral',
};

export const HAZARD_REVIEW_LABELS: Record<string, string> = {
  pending: '待复核',
  passed: '复核通过',
  failed: '复核不通过',
};

export const HAZARD_REVIEW_TYPES: Record<string, HseStatusType> = {
  pending: 'info',
  passed: 'success',
  failed: 'danger',
};

export const HAZARD_LEVEL_LABELS: Record<string, string> = {
  critical: '重大',
  high: '较大',
  medium: '一般',
  low: '低',
};

export const HAZARD_LEVEL_TYPES: Record<string, HseStatusType> = {
  critical: 'danger',
  high: 'danger',
  medium: 'warning',
  low: 'info',
};

/** 本地时区 YYYY-MM-DD（PG DATE/TIMESTAMP 序列化为 ISO UTC，直接 slice 在东八区会偏一天） */
export function formatDate(value?: null | string): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** 本地时区 YYYY-MM-DD HH:mm */
export function formatDateTime(value?: null | string): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  const h = `${d.getHours()}`.padStart(2, '0');
  const min = `${d.getMinutes()}`.padStart(2, '0');
  return `${formatDate(value)} ${h}:${min}`;
}

/** NDatePicker 毫秒时间戳 → 本地时区 YYYY-MM-DD（后端 DATE 列入参格式） */
export function tsToDate(ts?: null | number): string | undefined {
  if (ts === null || ts === undefined) return undefined;
  const d = new Date(ts);
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** NDatePicker 毫秒时间戳 → ISO（后端 TIMESTAMP 列入参格式） */
export function tsToIso(ts?: null | number): string | undefined {
  if (ts === null || ts === undefined) return undefined;
  return new Date(ts).toISOString();
}
