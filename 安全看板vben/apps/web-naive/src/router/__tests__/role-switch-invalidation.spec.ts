import { describe, expect, it } from 'vitest';

import {
  buildRoleKey,
  shouldRegenerateAccess,
} from '../access-home';

describe('角色指纹与访问重建判定（E线 · NAVIGATION-WORKFLOW-02）', () => {
  it('角色集合顺序/重复不影响指纹', () => {
    expect(buildRoleKey(['hse_manager', 'admin', 'admin'])).toBe('admin|hse_manager');
    expect(buildRoleKey([])).toBe('');
  });

  it('首次加载（无历史指纹）不触发重建', () => {
    expect(shouldRegenerateAccess('', ['admin'])).toBe(false);
  });

  it('同角色刷新/导航不触发重建', () => {
    expect(shouldRegenerateAccess('admin|hse_manager', ['hse_manager', 'admin'])).toBe(false);
  });

  it('切换用户导致角色变化 → 重建菜单与路由', () => {
    expect(shouldRegenerateAccess('admin', ['production'])).toBe(true);
  });

  it('角色被清空（登出/权限撤销）→ 重建，避免保留旧菜单', () => {
    expect(shouldRegenerateAccess('admin', [])).toBe(true);
  });
});
