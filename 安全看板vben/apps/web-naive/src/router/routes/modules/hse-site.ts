import type { RouteRecordRaw } from 'vue-router';

import { $t } from '#/locales';

/**
 * 现场管理（阶段06B-1 · 首个实施批次）
 * 父菜单：/site（order 6，redirect /site/violation）
 * 子页面：/site/violation（三违管理，父级，redirect /site/violation/ledger）
 *    ├ /site/violation/analysis（三违分析）→ 复制「网格长巡查管理」页（网格 CRUD + 统计 + 导入）
 *    └ /site/violation/ledger（三违台账）→ 从「网格长巡查台账」筛选（三违行为≠无三违行为 且 整改后照片有内容）
 *        /site/fire-facility（消防设施管理）、/site/grid（网格管理，父级）
 *    ├ /site/grid/mgmt（网格长巡查管理）→ 原网格管理页（区域/网格长配置 CRUD + 导入 + 统计）
 *    └ /site/grid/ledger（网格长巡查台账）→ 巡查记录台账（自定义表格 · 单元格编辑 · 虚拟滚动）
 * 路由由 src/router/routes/index.ts 的 import.meta.glob（glob 模式见该文件）自动发现；
 * 不设置 ignoreAccess，不纳入 publicRoutes，由 accessRoutes 依 authority:['admin'] 登录后过滤。
 * name/path/order/icon/authority 与 web-antd 基线 hse-06-site.ts 一致。
 */
const routes: RouteRecordRaw[] = [
  {
    meta: {
      icon: 'lucide:map-pin',
      order: 6,
      title: $t('page.hse.site'),
      // 祖先仅负责放行子树：网格长（现场巡查）、安环监督、乡镇负责人。
      // 其余子页各自保有更严格的 authority，不随父级无差别扩大。
      authority: [
        'admin',
        'grid_inspector',
        'group_admin',
        'hse_manager',
        'township_manager',
      ],
      keepAlive: true,
    },
    name: 'HseSite',
    path: '/site',
    // 所有可见角色均具备网格巡查管理入口，作为父级统一落地页，避免直输 /site 落到 403
    redirect: '/site/grid/mgmt',
    children: [
      {
        meta: {
          title: $t('page.hse.siteViolation'),
          icon: 'lucide:octagon-alert',
          // 三违监督：安环监督查看候选/记录，管理层查看分析；
          // 分析/考核等子页各自保有更严格授权，不随父级扩大。
          authority: ['admin', 'group_admin', 'hse_manager'],
          keepAlive: true,
        },
        name: 'SiteViolation',
        path: '/site/violation',
        redirect: '/site/violation/analysis',
        children: [
          {
            meta: {
              title: $t('page.hse.siteViolationCandidates'),
              icon: 'lucide:list-filter',
              // 三违候选管理：仅安环监督（可见性），安全边界仍在后端强校验。
              authority: ['admin', 'hse_manager'],
            },
            name: 'SiteViolationCandidates',
            path: '/site/violation/candidates',
            component: () => import('#/views/site/violation/candidates/index.vue'),
          },
          {
            meta: {
              title: '三违记录管理',
              icon: 'lucide:file-warning',
              // E-08-01 正式三违记录管理：挂载既有 views/site/violation/index.vue。
              // 后端 /api/violations 读写均 requireRole('admin','hse_manager')，
              // 前端可见集合必须与后端一致，不能出现“可见即 403”。
              authority: ['admin', 'hse_manager'],
            },
            name: 'SiteViolationRecords',
            path: '/site/violation/records',
            component: () => import('#/views/site/violation/index.vue'),
          },
          {
            meta: {
              title: $t('page.hse.siteViolationAnalysis'),
              icon: 'lucide:bar-chart-3',
              // 后端 /api/hse/sanwei-analysis 读接口授权 admin/hse_manager/group_admin
              authority: ['admin', 'group_admin', 'hse_manager'],
            },
            name: 'SiteViolationAnalysis',
            path: '/site/violation/analysis',
            component: () => import('#/views/analysis/violation/index.vue'),
          },
          {
            meta: {
              title: $t('page.hse.siteViolationLedger'),
              icon: 'lucide:clipboard-list',
              authority: ['admin'],
              hideInMenu: true,
            },
            name: 'SiteViolationLedgerLegacy',
            path: '/site/violation/ledger',
            redirect: '/ledger/violation',
          },
          {
            meta: {
              title: '三违管理考核',
              icon: 'lucide:list-checks',
              authority: ['admin', 'hse_manager'],
            },
            name: 'SiteViolationAssessment',
            path: '/site/violation/assessment',
            component: () => import('#/views/hse/violation-assessment/index.vue'),
          },
        ],
      },
      {
        meta: {
          title: $t('page.hse.siteFireFacility'),
          icon: 'lucide:flame',
          authority: ['admin', 'hse_manager', 'township_manager'],
        },
        name: 'SiteFireFacility',
        path: '/site/fire-facility',
        component: () => import('#/views/site/fire-facility/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.siteTransferStations'),
          icon: 'lucide:map-pin',
          authority: ['admin'],
        },
        name: 'SiteTransferStations',
        path: '/site/transfer-stations',
        component: () => import('#/views/site/transfer-stations/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.siteVehicleChecks'),
          icon: 'lucide:truck',
          authority: ['admin'],
          // [REMOVED-FROM-MENU] 按业务要求将「车辆三检」从「现场管理」菜单移除；路由与页面代码保留，hideInMenu 隐藏，可随时恢复。
          hideInMenu: true,
        },
        name: 'SiteVehicleChecks',
        path: '/site/vehicle-checks',
        component: () => import('#/views/site/vehicle-checks/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.siteGrid'),
          icon: 'lucide:grid-3x3',
          // 网格管理：网格长巡查入口 + 安环监督归属 + 乡镇负责人本域网格 + 管理层只读；
          // 已归属记录等子页各自保有更严格授权，不随父级扩大。
          authority: [
            'admin',
            'grid_inspector',
            'group_admin',
            'hse_manager',
            'township_manager',
          ],
          keepAlive: true,
        },
        name: 'SiteGrid',
        path: '/site/grid',
        redirect: '/site/grid/mgmt',
        children: [
          {
            meta: {
            title: $t('page.hse.siteGridPatrolMgmt'),
            icon: 'lucide:shield-check',
            // 后端网格记录读权限 hse:site:grid:view 含 group_admin（只读）
            authority: [
              'admin',
              'grid_inspector',
              'group_admin',
              'township_manager',
            ],
            },
            name: 'SiteGridPatrolMgmt',
            path: '/site/grid/mgmt',
            component: () => import('#/views/site/grid/index.vue'),
          },
          {
            meta: {
              title: $t('page.hse.siteGridPatrolLedger'),
              icon: 'lucide:clipboard-list',
              authority: ['admin', 'grid_inspector', 'township_manager'],
              // 与「台账中心 → 网格长巡查台账」(/ledger/grid) 同一页面；
              // 此处仅作为旧链接兼容跳转，不在菜单中重复出现两个同名入口。
              hideInMenu: true,
            },
            name: 'SiteGridPatrolLedger',
            path: '/site/grid/ledger',
            redirect: '/ledger/grid',
          },
          {
            meta: {
              title: $t('page.hse.siteGridAttribution'),
              icon: 'lucide:user-check',
              // 仅安环监督可见（可见性控制，安全边界仍在后端强校验）
              authority: ['admin', 'hse_manager'],
            },
            name: 'SiteGridAttribution',
            path: '/site/grid/attribution',
            component: () => import('#/views/site/grid/attribution/index.vue'),
          },
          {
            meta: {
              title: $t('page.hse.siteGridAttributed'),
              icon: 'lucide:list-checks',
              // 04-D-B 已归属记录查询：权限闭环与人工归属一致（后端 requireRole 强制，
              // 前端 authority 仅控制可见性）；grid_inspector / township_manager 不可见。
              authority: ['admin', 'hse_manager'],
            },
            name: 'SiteGridAttributed',
            path: '/site/grid/attributed',
            component: () => import('#/views/site/grid/attributed/index.vue'),
          },
        ],
      },
      {
        meta: {
          title: $t('page.hse.siteDriver'),
          icon: 'lucide:users',
          authority: ['admin'],
          keepAlive: true,
        },
        name: 'SiteDriver',
        path: '/site/driver',
        redirect: '/site/driver/assessment',
        children: [
          {
            meta: {
              title: $t('page.hse.siteDriverAssessment'),
              icon: 'lucide:file-check',
              authority: ['admin'],
            },
            name: 'SiteDriverAssessment',
            path: '/site/driver/assessment',
            component: () => import('#/views/site/driver/assessment/index.vue'),
          },
          {
            meta: {
              title: $t('page.hse.siteDriverViolation'),
              icon: 'lucide:traffic-cone',
              authority: ['admin'],
            },
            name: 'SiteDriverViolation',
            path: '/site/driver/violation',
            component: () => import('#/views/site/driver/violation/index.vue'),
          },
          {
            meta: {
              title: $t('page.hse.siteDriverMonthly'),
              icon: 'lucide:clipboard-list',
              authority: ['admin'],
            },
            name: 'SiteDriverMonthly',
            path: '/site/driver/monthly',
            component: () => import('#/views/site/driver/monthly/index.vue'),
          },
        ],
      },
    ],
  },
];

export default routes;
