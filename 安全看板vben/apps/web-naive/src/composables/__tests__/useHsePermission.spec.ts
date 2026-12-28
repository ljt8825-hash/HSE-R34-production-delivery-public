// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  createHsePermissionChecker,
  resolveHsePermissions,
  resolveHseRoles,
} from '../hsePermissionCore';

describe('HSE 权限工具（user/info.permissions 为唯一真源）', () => {
  it('有码：持有权限码时 can 为 true', () => {
    const checker = createHsePermissionChecker([
      'hse:hazard:view',
      'hse:hazard:statistics:view',
    ]);
    expect(checker.can('hse:hazard:view')).toBe(true);
    expect(checker.can('hse:hazard:statistics:view')).toBe(true);
  });

  it('无码：未持有权限码时 can 为 false', () => {
    const checker = createHsePermissionChecker([
      'hse:hazard:view',
      'hse:hazard:statistics:view',
    ]);
    expect(checker.can('hse:hazard:create')).toBe(false);
    expect(checker.can('hse:hazard:review')).toBe(false);
    expect(checker.can('hse:hazard:close')).toBe(false);
  });

  it('空权限 / 缺失 / 非法值：全部 fail-closed', () => {
    for (const permissions of [[], undefined, null, 0, {}, [null, 1, '']]) {
      const checker = createHsePermissionChecker(permissions);
      expect(checker.can('hse:hazard:view')).toBe(false);
      expect(checker.canAny(['hse:hazard:view', 'hse:overview:view'])).toBe(false);
      expect(checker.canAll([])).toBe(false);
    }
    expect(resolveHsePermissions(null)).toEqual([]);
    expect(resolveHsePermissions({ permissions: 'not-an-array' })).toEqual([
      'not-an-array',
    ]);
  });

  it('未知角色（无 permissions）：fail-closed，不回退 viewer', () => {
    const userInfo = { roles: ['unknown_role'], username: 'qa_unknown' };
    expect(resolveHsePermissions(userInfo)).toEqual([]);
    expect(resolveHseRoles(userInfo)).toEqual(['unknown_role']);
    const checker = createHsePermissionChecker(
      resolveHsePermissions(userInfo),
      resolveHseRoles(userInfo),
    );
    expect(checker.can('hse:hazard:view')).toBe(false);
    expect(checker.can('hse:overview:view')).toBe(false);
    expect(checker.hasRole('viewer')).toBe(false);
  });

  it('多码 any：任一命中即可', () => {
    const checker = createHsePermissionChecker([
      'hse:site:create',
      'hse:site:update',
    ]);
    expect(checker.canAny(['hse:site:delete', 'hse:site:update'])).toBe(true);
    expect(checker.canAny(['hse:site:delete', 'hse:site:export'])).toBe(false);
    expect(checker.canAny([])).toBe(false);
  });

  it('多码 all：必须全部命中，空集合 fail-closed', () => {
    const checker = createHsePermissionChecker([
      'hse:training:create',
      'hse:training:update',
    ]);
    expect(
      checker.canAll(['hse:training:create', 'hse:training:update']),
    ).toBe(true);
    expect(
      checker.canAll(['hse:training:create', 'hse:training:delete']),
    ).toBe(false);
    expect(checker.canAll([])).toBe(false);
  });

  it('system_admin 的 * 视为全量权限', () => {
    const checker = createHsePermissionChecker(['*'], ['system_admin']);
    expect(checker.can('hse:hazard:close')).toBe(true);
    expect(checker.can('hse:training:audit')).toBe(true);
    expect(checker.canAny(['hse:anything:unknown'])).toBe(true);
  });

  it('角色集合来自 user/info.roles，缺失时不做推断', () => {
    expect(resolveHseRoles({ roles: ['admin'] })).toEqual(['admin']);
    expect(resolveHseRoles({ role: 'hse_manager' })).toEqual(['hse_manager']);
    expect(resolveHseRoles({})).toEqual([]);
    const checker = createHsePermissionChecker([], ['admin', 'hse_manager']);
    expect(checker.hasRole('admin')).toBe(true);
    expect(checker.hasRole('production')).toBe(false);
  });
});
