import { describe, expect, it } from 'vitest';

import { formatDurationText, statRate, statValue } from '../statsDisplay';

describe('B-FIX-03 培训统计展示口径', () => {
  it('真实 0 显示 0（不显示 -）', () => {
    expect(statValue(0)).toBe(0);
    expect(statRate(0)).toBe('0%');
    expect(formatDurationText(0)).toBe('0分钟');
  });

  it('字段缺失显示 -', () => {
    expect(statValue(undefined)).toBe('-');
    expect(statValue(null)).toBe('-');
    expect(statRate(undefined)).toBe('-');
    expect(formatDurationText(undefined)).toBe('-');
  });

  it('统计加载失败（数据库断连）全部显示 -', () => {
    expect(statValue(0, true)).toBe('-');
    expect(statValue(12, true)).toBe('-');
    expect(statRate(75, true)).toBe('-');
    expect(formatDurationText(240, true)).toBe('-');
  });

  it('真实数值正常展示', () => {
    expect(statValue(12)).toBe(12);
    expect(statRate(75)).toBe('75%');
    expect(formatDurationText(240)).toBe('4小时');
    expect(formatDurationText(90)).toBe('1小时30分钟');
  });
});
