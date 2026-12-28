import type { RouteRecordRaw } from 'vue-router';

import { describe, expect, it } from 'vitest';

import {
  NO_ACCESS_PATH,
  prepareRoutesWithForbidden,
  resolveHomePath,
  isAuthorityAllowed,
} from '../access-home';

function leaf(path: string, authority?: string[]): RouteRecordRaw {
  return {
    component: {},
    meta: { authority, title: path },
    path,
  } as unknown as RouteRecordRaw;
}

const forbiddenComponent = {} as RouteRecordRaw['component'];

describe('isAuthorityAllowed', () => {
  it('未声明 authority 视为公开', () => {
    expect(isAuthorityAllowed(undefined, [])).toBe(true);
    expect(isAuthorityAllowed([], ['viewer'])).toBe(true);
  });

  it('按角色交集判断可见性', () => {
    expect(isAuthorityAllowed(['admin', 'hse_manager'], ['hse_manager'])).toBe(
      true,
    );
    expect(isAuthorityAllowed(['admin'], ['production'])).toBe(false);
    expect(isAuthorityAllowed(['admin'], ['unknown_role'])).toBe(false);
  });
});

describe('resolveHomePath 角色 → 默认首页', () => {
  const allPaths = [
    '/overview/safety-overview',
    '/inspection/tasks',
    '/site/grid/mgmt',
    '/hazards/list',
    '/training/records-manage',
    '/training/plans',
    '/site/violation/records',
    '/ledger/grid',
  ];
  const routes = allPaths.map((path) => leaf(path));
  const cases: Array<[string, string]> = [
    ['admin', '/overview/safety-overview'],
    ['hse_manager', '/overview/safety-overview'],
    ['group_admin', '/overview/safety-overview'],
    ['township_manager', '/overview/safety-overview'],
    ['viewer', '/overview/safety-overview'],
    ['production', '/inspection/tasks'],
    ['grid_inspector', '/site/grid/mgmt'],
  ];

  it.each(cases)('%s → %s', (role, expected) => {
    expect(resolveHomePath([role], routes)).toBe(expected);
  });

  it('候选页不可访问时回退到首个可见路由', () => {
    const partial = [leaf('/hazards/list')];
    expect(resolveHomePath(['production'], partial)).toBe('/hazards/list');
  });

  it('没有任何可访问路由时落到无权限页', () => {
    const protectedRoutes = allPaths.map((path) => leaf(path, ['admin']));
    const prepared = prepareRoutesWithForbidden(
      protectedRoutes,
      ['unknown_role'],
      forbiddenComponent,
    );
    expect(resolveHomePath(['unknown_role'], prepared)).toBe(NO_ACCESS_PATH);
    expect(resolveHomePath(['viewer'], [])).toBe(NO_ACCESS_PATH);
  });

  it('隐藏路由不能作为落地页', () => {
    const hidden = leaf('/overview/safety-overview');
    (hidden.meta as Record<string, unknown>).hideInMenu = true;
    const routesWithHidden = [hidden, leaf('/hazards/list')];
    expect(resolveHomePath(['viewer'], routesWithHidden)).toBe('/hazards/list');
  });
});

describe('prepareRoutesWithForbidden 未授权路由 403 化', () => {
  const routes = [
    {
      meta: { authority: ['admin'], title: 'A' },
      path: '/a',
      children: [
        {
          component: {},
          meta: { authority: ['admin'], title: 'A1' },
          path: '/a/1',
        },
      ],
    },
    {
      component: {},
      meta: { authority: ['viewer'], title: 'B' },
      path: '/b',
    },
  ] as unknown as RouteRecordRaw[];

  it('无权限路由保留注册、隐藏菜单并替换为 403', () => {
    const result = prepareRoutesWithForbidden(
      routes,
      ['viewer'],
      forbiddenComponent,
    );
    const a = result[0]!;
    const a1 = a.children![0]!;
    expect(a.meta?.menuVisibleWithForbidden).toBe(true);
    expect(a.meta?.hideInMenu).toBe(true);
    expect(a.redirect).toBe('/a/1');
    expect(a.component).toBeUndefined();
    expect(a1.meta?.menuVisibleWithForbidden).toBe(true);
    expect(a1.meta?.hideInMenu).toBe(true);
    expect(a1.component).toBe(forbiddenComponent);
    // 有权限的 /b 保持原组件且不被隐藏
    expect(result[1]!.component).not.toBe(forbiddenComponent);
    expect(result[1]!.meta?.hideInMenu).toBeUndefined();
  });

  it('父级无权限时子级一并收敛为 403（不出现可绕过子路由）', () => {
    const result = prepareRoutesWithForbidden(
      routes,
      [],
      forbiddenComponent,
    );
    expect(result[0]!.children![0]!.component).toBe(forbiddenComponent);
    expect(result[1]!.component).toBe(forbiddenComponent);
  });

  it('有权限角色不会被改写', () => {
    const result = prepareRoutesWithForbidden(
      routes,
      ['admin'],
      forbiddenComponent,
    );
    expect(result[0]!.component).toBeUndefined();
    expect(result[0]!.redirect).toBeUndefined();
    expect(result[0]!.meta?.hideInMenu).toBeUndefined();
    expect(result[0]!.children![0]!.component).not.toBe(forbiddenComponent);
  });

  it('无权路由不得以 affixTab 固定到标签栏（避免 403 死入口）', () => {
    const affixRoutes = [
      {
        component: {},
        meta: { affixTab: true, authority: ['admin'], title: '分析页' },
        path: '/analytics',
      },
      {
        component: {},
        meta: { affixTab: true, authority: ['viewer'], title: '可见页' },
        path: '/visible',
      },
    ] as unknown as RouteRecordRaw[];

    const result = prepareRoutesWithForbidden(
      affixRoutes,
      ['viewer'],
      forbiddenComponent,
    );
    expect(result[0]!.meta?.affixTab).toBe(false);
    expect(result[1]!.meta?.affixTab).toBe(true);
  });
});
