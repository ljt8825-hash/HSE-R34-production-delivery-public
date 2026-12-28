import type { RouteRecordRaw } from 'vue-router';

/**
 * 检查管理（B线 · HSE-DESKTOP-INSPECTION-MANAGEMENT-IMPLEMENTATION-01）
 *
 * 后端契约（既有能力）：/api/hse/employee/inspection-plans|inspection-tasks|
 * inspection-records|hazard-records|checklist-*。
 * 前端 authority 仅控制菜单可见性，安全边界仍在后端强校验。
 * 角色：admin / hse_manager（检查管理、计划管理）/ production（仅检查任务执行）。
 *
 * 路由真源=静态路由（架构基线 V1.0），由 src/router/routes/index.ts 的
 * import.meta.glob 自动发现；不设置 ignoreAccess，登录后经 authority 过滤。
 *
 * 业务边界：检查发现的隐患走 hazard_record 既有状态机，本模块仅查询/关联，
 * 不另造隐患状态机；隐患治理闭环（整改/复查）属隐患治理线职责。
 */
const routes: RouteRecordRaw[] = [
  {
    meta: {
      icon: 'lucide:clipboard-check',
      order: 7,
      title: '检查管理',
      authority: ['admin', 'hse_manager', 'production'],
      keepAlive: true,
    },
    name: 'InspectionCenter',
    path: '/inspection',
    redirect: '/inspection/tasks',
    children: [
      {
        meta: {
          title: '检查任务',
          icon: 'lucide:list-todo',
          authority: ['admin', 'hse_manager', 'production'],
          keepAlive: true,
        },
        name: 'InspectionTasks',
        path: '/inspection/tasks',
        component: () => import('#/views/inspection/tasks/index.vue'),
      },
      {
        meta: {
          title: '检查计划',
          icon: 'lucide:calendar-check',
          // 计划管理属安环监督职责；production 仅执行检查任务，不管理计划
          authority: ['admin', 'hse_manager'],
          keepAlive: true,
        },
        name: 'InspectionPlans',
        path: '/inspection/plans',
        component: () => import('#/views/inspection/plans/index.vue'),
      },
      {
        meta: {
          title: '检查任务详情',
          authority: ['admin', 'hse_manager', 'production'],
          hideInMenu: true,
        },
        name: 'InspectionTaskDetail',
        path: '/inspection/tasks/detail/:id',
        component: () => import('#/views/inspection/tasks/detail.vue'),
      },
    ],
  },
];

export default routes;
