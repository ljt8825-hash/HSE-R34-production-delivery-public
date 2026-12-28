import type { RouteRecordRaw } from 'vue-router';

/**
 * 登录落地页 / 首页计算 / 未授权路由 403 收敛
 *
 * 背景：所有角色固定跳同一页会导致部分角色落地到无权限路由（404/403）。
 * 这里按「当前用户角色 + 实际可访问路由」计算默认首页，
 * 只有确实存在于可访问路由表中的路径才会被选中，避免落到无权限页面。
 */

/** 首页哨兵：路由守卫拦截该路径后按角色重定向 */
const HOME_SENTINEL = '/';

/** 无任何可访问业务菜单时的说明页路径（由兜底路由渲染） */
const NO_ACCESS_PATH = '/no-access';

/** 角色 → 优先首页候选（按顺序取第一个真实可访问的路径） */
const ROLE_HOME_CANDIDATES: Record<string, string[]> = {
  admin: ['/overview/safety-overview'],
  group_admin: ['/overview/safety-overview'],
  grid_inspector: ['/site/grid/mgmt', '/ledger/grid', '/ledger/violation'],
  hse_manager: ['/overview/safety-overview'],
  production: [
    '/inspection/tasks',
    '/hazards/list',
    '/training/records-manage',
  ],
  township_manager: [
    '/overview/safety-overview',
    '/hazards/list',
    '/site/violation/records',
    '/training/plans',
  ],
  viewer: ['/overview/safety-overview', '/overview/leader-dashboard'],
};

/** 当前登录角色指纹（排序去重，用于检测切换用户/角色变化） */
function buildRoleKey(roles: string[] = []): string {
  return [...new Set(roles)].sort().join('|');
}

/**
 * 是否需要在同一会话内重新生成可访问路由/菜单。
 * 场景：退出后以另一角色登录（未整页刷新）时，accessStore.isAccessChecked 仍为 true，
 * 若直接沿用旧路由，会出现「菜单与当前角色权限不一致」。检测到角色指纹变化即重建。
 */
function shouldRegenerateAccess(
  previousRoleKey: string,
  currentRoles: string[] = [],
): boolean {
  if (!previousRoleKey) return false;
  return previousRoleKey !== buildRoleKey(currentRoles);
}

interface LeafRoute {
  hidden: boolean;
  path: string;
}

/** 判断角色集合是否命中路由 authority（未声明 authority 视为公开） */
function isAuthorityAllowed(
  authority: string[] | undefined,
  roles: string[] = [],
): boolean {
  if (!authority || authority.length === 0) {
    return true;
  }
  return roles.some((role) => authority.includes(role));
}

/** 收集所有可访问的叶子路由路径 */
function collectLeaves(
  routes: RouteRecordRaw[],
  acc: LeafRoute[] = [],
): LeafRoute[] {
  for (const route of routes) {
    const children = route.children ?? [];
    if (children.length > 0) {
      collectLeaves(children, acc);
      continue;
    }
    if (!route.path || route.path.includes('(.*)')) {
      continue;
    }
    acc.push({
      hidden:
        Boolean(route.meta?.hideInMenu) || Boolean(route.meta?.noBasicLayout),
      path: route.path,
    });
  }
  return acc;
}

/**
 * 按角色 + 可访问路由计算默认首页
 * @param roles 当前登录用户角色
 * @param accessibleRoutes 已按权限过滤后的可访问路由
 */
function resolveHomePath(
  roles: string[] = [],
  accessibleRoutes: RouteRecordRaw[] = [],
): string {
  const leaves = collectLeaves(accessibleRoutes);
  const accessiblePaths = new Set(
    leaves.filter((l) => !l.hidden).map((l) => l.path),
  );

  for (const role of roles) {
    const candidates = ROLE_HOME_CANDIDATES[role] ?? [];
    for (const candidate of candidates) {
      if (accessiblePaths.has(candidate)) {
        return candidate;
      }
    }
  }

  const firstVisible = leaves.find((leaf) => !leaf.hidden);
  return firstVisible?.path ?? NO_ACCESS_PATH;
}

/**
 * 为「无权访问」的已知路由注入 403 组件。
 *
 * Vben 默认的 generateRoutesByFrontend 会直接裁掉无权路由，
 * 直输 URL 只能落到 404 兜底，无法明确区分「无权限」与「不存在」。
 * 这里保留无权路由并标记 menuVisibleWithForbidden + hideInMenu：
 * - 路由已注册，刷新 / 直输 URL 均能命中；
 * - 组件替换为 forbidden.vue，展示明确 403 与返回首页入口；
 * - 菜单隐藏，不出现无权入口。
 */
function prepareRoutesWithForbidden(
  routes: RouteRecordRaw[],
  roles: string[] = [],
  forbiddenComponent: RouteRecordRaw['component'],
  deniedByAncestor = false,
): RouteRecordRaw[] {
  return routes.map((route): RouteRecordRaw => {
    const denied =
      deniedByAncestor || !isAuthorityAllowed(route.meta?.authority, roles);
    const children = route.children?.length
      ? prepareRoutesWithForbidden(
          route.children,
          roles,
          forbiddenComponent,
          denied,
        )
      : undefined;

    if (!denied) {
      return children ? { ...route, children } : { ...route };
    }

    const meta = {
      ...(route.meta ?? {}),
      // 无权路由不得以 affixTab 固定到标签栏：否则无权限角色仍会看到
      // 一个固定的「分析页」等标签，点击后只能进入 403，属于误导性入口。
      affixTab: false,
      hideInMenu: true,
      menuVisibleWithForbidden: true,
    } as RouteRecordRaw['meta'];

    // 有子路由时组件会被 generateAccessible 移除，改为 redirect 到首个子路由，
    // 子路由同样已被标记为 403，直输父路径仍能稳定落到 403 页面。
    if (children && children.length > 0) {
      return {
        ...route,
        children,
        component: undefined,
        meta,
        redirect: children[0]!.path,
      };
    }

    const { redirect: _redirect, ...leafRoute } = route;
    return {
      ...leafRoute,
      component: forbiddenComponent,
      meta,
    } as RouteRecordRaw;
  });
}

/** 将路由 path 模板转换为可匹配真实路径的判断函数 */
function pathMatcher(pattern: string): (path: string) => boolean {
  const segments = pattern.split('/').filter(Boolean);
  return (path: string) => {
    const target = path.split('/').filter(Boolean);
    if (target.length !== segments.length) {
      return false;
    }
    return segments.every((segment, index) => {
      if (segment.startsWith(':')) {
        return true;
      }
      return segment === target[index];
    });
  };
}

/**
 * 在完整路由表中查找与路径匹配的路由（用于区分「权限不足」与「页面不存在」）
 */
function findRouteByPath(
  routes: RouteRecordRaw[],
  path: string,
): RouteRecordRaw | undefined {
  for (const route of routes) {
    if (
      route.path &&
      !route.path.includes('(.*)') &&
      pathMatcher(route.path)(path)
    ) {
      return route;
    }
    if (route.children?.length) {
      const matched = findRouteByPath(route.children, path);
      if (matched) {
        return matched;
      }
    }
  }
  return undefined;
}

export {
  buildRoleKey,
  findRouteByPath,
  HOME_SENTINEL,
  isAuthorityAllowed,
  NO_ACCESS_PATH,
  prepareRoutesWithForbidden,
  resolveHomePath,
  ROLE_HOME_CANDIDATES,
  shouldRegenerateAccess,
};
