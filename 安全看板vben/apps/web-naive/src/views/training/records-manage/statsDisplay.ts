/**
 * 培训统计展示口径（B-FIX-03）
 *
 * 规则：
 *  - 真实计算结果为 0 → 显示 0；
 *  - 统计加载失败（hasError）或字段缺失 → 显示 '-';
 *  - 不把缺失字段用 ?? 0 伪装成真实统计结果。
 */
export type StatDisplayValue = number | string;

export function statValue(
  value: number | null | undefined,
  hasError = false,
): StatDisplayValue {
  if (hasError) return '-';
  if (value === null || value === undefined) return '-';
  const n = Number(value);
  return Number.isNaN(n) ? '-' : n;
}

export function statRate(
  value: number | null | undefined,
  hasError = false,
): string {
  const v = statValue(value, hasError);
  return v === '-' ? '-' : `${v}%`;
}

export function formatDurationText(
  value: number | null | undefined,
  hasError = false,
): string {
  const v = statValue(value, hasError);
  if (v === '-') return '-';
  const m = Number(v) || 0;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest > 0 ? `${h}小时${rest}分钟` : `${h}小时`;
  }
  return `${m}分钟`;
}
