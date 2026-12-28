import type { RouteRecordRaw } from 'vue-router';

import { $t } from '#/locales';

/**
 * HSE 一级菜单「安全总览」
 *
 * 整流自 web-antd 基线 hse-01-overview.ts（A 批次前 5 个二级页）。
 *
 * 角色口径：admin / hse_manager / group_admin（管理层只读）/ township_manager / viewer（只读）。
 * 其余分析类子页按职责分别授权，不随父级无差别扩大。
 */
const routes: RouteRecordRaw[] = [
  {
    meta: {
      icon: 'lucide:layout-dashboard',
      order: 1,
      title: $t('page.hse.overview'),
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
    name: 'HseOverview',
    path: '/overview',
    // 安全总览落地页 = 公司级真实总览（HSE-SAFETY-OVERVIEW-REAL-IMPLEMENTATION-01）；
    // leader-dashboard（乡镇钻取看板）保留为第二子页，功能不同不重复。
    redirect: '/overview/safety-overview',
    children: [
      {
        // 公司级安全总览（WP-01~05）：真实聚合接口数据，非静态驾驶舱。
        // 只读页面：admin / hse_manager / 管理层 / 乡镇 / viewer 均可查看。
        meta: {
          title: $t('page.hse.safetyOverview'),
          icon: 'lucide:gauge',
          authority: [
            'admin',
            'group_admin',
            'hse_manager',
            'production',
            'township_manager',
            'viewer',
          ],
        },
        name: 'HseSafetyOverview',
        path: '/overview/safety-overview',
        component: () => import('#/views/hse/safety-overview/index.vue'),
      },
      {
        // 领导视角统一看板（M2）：挂载于「安全总览」下的二级子页，非一级菜单。
        // 只读页面：admin / hse_manager / 管理层（后端 /api/hse/leader-dashboard 实际授权口径）。
        // viewer 不含：该看板含人员/乡镇明细接口，不向普通只读用户开放。
        meta: {
          title: $t('page.hse.leaderDashboard'),
          icon: 'lucide:eye',
          authority: ['admin', 'group_admin', 'hse_manager'],
        },
        name: 'HseLeaderDashboard',
        path: '/overview/leader-dashboard',
        component: () => import('#/views/hse/leader-dashboard/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.executiveCockpit'),
          icon: 'lucide:building-2',
          authority: ['admin', 'group_admin'],
          hideInMenu: true,
        },
        name: 'HseExecutiveCockpit',
        path: '/overview/executive-cockpit',
        component: () => import('#/views/analysis/cockpit/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.bi'),
          icon: 'lucide:bar-chart-3',
          authority: ['admin', 'group_admin', 'hse_manager'],
        },
        name: 'HseBi',
        path: '/overview/bi',
        component: () => import('#/views/hse/bi/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.driverRiskCenter'),
          icon: 'lucide:car',
          authority: ['admin'],
        },
        name: 'HseDriverRiskCenter',
        path: '/overview/driver-risk-center',
        component: () => import('#/views/hse/driver-risk-center/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.accidentAnalysis'),
          icon: 'lucide:alert-triangle',
          authority: ['admin', 'hse_manager'],
        },
        name: 'HseAccidentAnalysis',
        path: '/overview/accident-analysis',
        component: () => import('#/views/analysis/accident/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.assessmentAnalysis'),
          icon: 'lucide:pie-chart',
          authority: ['admin', 'hse_manager'],
        },
        name: 'HseAssessmentAnalysis',
        path: '/overview/assessment-analysis',
        component: () => import('#/views/analysis/assessment/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.notifications'),
          icon: 'lucide:bell-ring',
          authority: ['admin', 'hse_manager'],
        },
        name: 'HseNotifications',
        path: '/overview/notifications',
        component: () => import('#/views/hse/notifications/index.vue'),
      },
    ],
  },
];

export default routes;
