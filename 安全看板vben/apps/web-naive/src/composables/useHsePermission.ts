/**
 * HSE 权限判断组合式函数（业务可用性闭环 A 线）
 *
 * 数据真源：GET /api/user/info 返回的 `permissions`（后端 ROLE_PERMISSIONS_MAP 派生的权限码）。
 * 注意：`GET /api/auth/codes` 返回的是【角色码】，不是权限码，不能用于权限判断。
 * 缺失 / 非法 / 未知角色一律 fail-closed（无权限），不回退 viewer。
 */
import { computed } from 'vue';

import { useUserStore } from '@vben/stores';

import {
  createHsePermissionChecker,
  resolveHsePermissions,
  resolveHseRoles,
} from './hsePermissionCore';

export {
  createHsePermissionChecker,
  resolveHsePermissions,
  resolveHseRoles,
} from './hsePermissionCore';
export type { HsePermissionChecker } from './hsePermissionCore';

/**
 * 页面级权限组合式函数。
 * 页面模板可直接使用 `can('hse:hazard:create')` 控制入口可见性。
 */
export function useHsePermission() {
  const userStore = useUserStore();
  const checker = computed(() =>
    createHsePermissionChecker(
      resolveHsePermissions(userStore.userInfo),
      resolveHseRoles(userStore.userInfo),
    ),
  );

  return {
    can: (code: string) => checker.value.can(code),
    canAny: (codes: readonly string[]) => checker.value.canAny(codes),
    canAll: (codes: readonly string[]) => checker.value.canAll(codes),
    hasRole: (...roles: string[]) => checker.value.hasRole(...roles),
    permissions: computed(() => checker.value.permissions),
    roles: computed(() => checker.value.roles),
  };
}
