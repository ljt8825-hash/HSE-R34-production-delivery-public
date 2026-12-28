import type { RouteRecordRaw } from 'vue-router';

import { $t } from '#/locales';

/**
 * 隐患排查治理（order: 5）
 * 父菜单：/hazards，redirect 到隐患清单
 * 角色：admin / hse_manager（隐患监督）/ production（隐患整改）/ township_manager
 */
const routes: RouteRecordRaw[] = [
  {
    meta: {
      icon: 'lucide:search-check',
      order: 5,
      title: $t('page.hse.hazardGovernance'),
      authority: [
        'admin',
        'group_admin',
        'hse_manager',
        'production',
        'township_manager',
        'viewer',
      ],
      keepAlive: true,
    },
    name: 'HseHazards',
    path: '/hazards',
    redirect: '/hazards/list',
    children: [
      {
        meta: {
          title: $t('page.hse.hazardList'),
          icon: 'lucide:clipboard-list',
          authority: [
            'admin',
            'group_admin',
            'hse_manager',
            'production',
            'township_manager',
            'viewer',
          ],
        },
        name: 'HazardsList',
        path: '/hazards/list',
        component: () => import('#/views/hazards/index.vue'),
      },
      {
        // 专项检查（G 线 SPECIAL-INSPECTION）：plan_type='special' 专项视图，
        // 与普通检查管理互不重复；与隐患治理并列菜单，发现隐患走隐患治理流程
        meta: {
          title: '专项检查',
          icon: 'lucide:target',
          authority: ['admin', 'hse_manager'],
        },
        name: 'SpecialInspection',
        path: '/hazards/special-inspection',
        component: () => import('#/views/hazards/special-inspection/index.vue'),
      },
      {
        meta: {
          title: '专项检查详情',
          authority: ['admin', 'hse_manager'],
          hideInMenu: true,
        },
        name: 'SpecialInspectionDetail',
        path: '/hazards/special-inspection/:id',
        component: () => import('#/views/hazards/special-inspection/detail.vue'),
      },
    ],
  },
];

export default routes;
