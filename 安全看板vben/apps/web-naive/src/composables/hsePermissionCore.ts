/**
 * HSE 权限判定纯函数（不依赖 Pinia / 浏览器环境，供单测与组合式函数复用）
 *
 * 数据真源：GET /api/user/info 返回的 `permissions`（后端 ROLE_PERMISSIONS_MAP 派生）。
 * `GET /api/auth/codes` 返回的是角色码，不能用于权限判断。
 * 缺失 / 非法 / 未知角色一律 fail-closed（无权限），不回退 viewer。
 */
export interface HsePermissionChecker {
  /** 是否持有单个权限码（system_admin 的 '*' 视为全量） */
  can: (code: string) => boolean;
  /** 是否持有任一权限码 */
  canAny: (codes: readonly string[]) => boolean;
  /** 是否持有全部权限码 */
  canAll: (codes: readonly string[]) => boolean;
  /** 是否属于任一角色 */
  hasRole: (...roles: string[]) => boolean;
  /** 当前权限码快照 */
  permissions: string[];
  /** 当前角色快照 */
  roles: string[];
}

function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter(
      (item): item is string => typeof item === 'string' && item.trim() !== '',
    );
  }
  if (typeof value === 'string' && value.trim() !== '') {
    return [value];
  }
  return [];
}

/** 从 user/info 响应中提取权限码（禁止返回固定值/回退） */
export function resolveHsePermissions(userInfo: unknown): string[] {
  if (!userInfo || typeof userInfo !== 'object') return [];
  return toStringList((userInfo as { permissions?: unknown }).permissions);
}

/** 从 user/info 响应中提取角色（兼容 roles 数组与单值 role） */
export function resolveHseRoles(userInfo: unknown): string[] {
  if (!userInfo || typeof userInfo !== 'object') return [];
  const source = userInfo as { role?: unknown; roles?: unknown };
  const roles = toStringList(source.roles);
  return roles.length > 0 ? roles : toStringList(source.role);
}

/** 构造不依赖 Pinia 的纯权限判定器（供单测与页面复用） */
export function createHsePermissionChecker(
  permissions: unknown,
  roles: unknown = [],
): HsePermissionChecker {
  const permissionSet = new Set(toStringList(permissions));
  const roleSet = new Set(toStringList(roles));
  const can = (code: string): boolean => {
    if (typeof code !== 'string' || code.trim() === '') return false;
    return permissionSet.has('*') || permissionSet.has(code);
  };
  return {
    can,
    canAny: (codes) => Array.isArray(codes) && codes.some((code) => can(code)),
    canAll: (codes) =>
      Array.isArray(codes) &&
      codes.length > 0 &&
      codes.every((code) => can(code)),
    hasRole: (...required) => required.some((role) => roleSet.has(role)),
    permissions: [...permissionSet],
    roles: [...roleSet],
  };
}
