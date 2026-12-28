import type { RouteRecordRaw } from 'vue-router';

import { $t } from '#/locales';

/**
 * 台账中心（ledger）
 * 所有数据录入/CRUD 类页面归入此模块
 */
const routes: RouteRecordRaw[] = [
  {
    meta: {
      icon: 'lucide:database',
      order: 5,
      title: '台账中心',
      authority: ['admin', 'hse_manager', 'grid_inspector', 'township_manager'],
    },
    name: 'LedgerCenter',
    path: '/ledger',
    // 网格长/乡镇无培训台账权限，落到三方共有的网格巡查台账，避免菜单入口 403
    redirect: '/ledger/grid',
    children: [
      {
        meta: {
          title: $t('page.hse.trainingLedger'),
          icon: 'lucide:book-open',
          authority: ['admin', 'hse_manager'],
        },
        name: 'TrainingLedger',
        path: '/ledger/training',
        component: () => import('#/views/ledger/training/index.vue'),
      },
      {
        meta: {
          title: '三违台账',
          icon: 'lucide:alert-triangle',
          authority: [
            'admin',
            'grid_inspector',
            'hse_manager',
            'township_manager',
          ],
        },
        name: 'ViolationLedger',
        path: '/ledger/violation',
        component: () => import('#/views/ledger/violation/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.siteGridPatrolLedger'),
          icon: 'lucide:clipboard-list',
          authority: ['admin', 'grid_inspector', 'township_manager'],
        },
        name: 'GridPatrolLedger',
        path: '/ledger/grid',
        component: () => import('#/views/ledger/grid/index.vue'),
      },
    ],
  },
];

export default routes;
