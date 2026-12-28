import type { RouteRecordRaw } from 'vue-router';

import { $t } from '#/locales';

/**
 * 培训考核（order 8）
 * 父菜单：/training（order 8，redirect 到培训计划）
 * 角色：admin / hse_manager（培训监督）/ production（培训执行）/ township_manager
 * 子页面（对齐基线 hse-08-training.ts）：
 *   /training/plans          培训计划（可见）
 *   /training/records        培训记录（可见，视图目录 ledger）
 *   /training/assessments    考核管理（隐藏）
 *   /training/certificates   证书管理（可见，视图目录 certificates）
 *   /training/comprehensive  综合考核（隐藏，视图目录 stats）
 */
const routes: RouteRecordRaw[] = [
  {
    meta: {
      icon: 'lucide:graduation-cap',
      order: 8,
      title: $t('page.hse.training'),
      authority: ['admin', 'hse_manager', 'production', 'township_manager'],
      keepAlive: true,
    },
    name: 'HseTraining',
    path: '/training',
    // production 无培训计划权限，统一落到全角色可访问的培训记录，避免直输 /training 403
    redirect: '/training/records-manage',
    children: [
      {
        meta: {
          title: $t('page.hse.trainingPlans'),
          icon: 'lucide:calendar-check',
          // 培训计划属监督/管理职责；production 仅执行培训记录与查看证书
          authority: ['admin', 'hse_manager', 'township_manager'],
        },
        name: 'TrainingPlans',
        path: '/training/plans',
        component: () => import('#/views/training/plans/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.trainingRecordManage'),
          icon: 'lucide:clipboard-list',
          authority: ['admin', 'hse_manager', 'production', 'township_manager'],
        },
        name: 'TrainingRecordsManage',
        path: '/training/records-manage',
        component: () => import('#/views/training/records-manage/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.trainingExamResults'),
          icon: 'lucide:file-check-2',
          // 与后端 EXAM_PERMISSIONS.read 对齐（read 另含 hr，但父菜单 /training 未开放 hr，
          // 故此处不放 hr，避免出现「菜单可见但父级拦截」的假入口）
          authority: ['admin', 'hse_manager', 'production'],
        },
        name: 'TrainingExamResults',
        path: '/training/exam-results',
        component: () => import('#/views/training/exam-results/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.trainingLedger'),
          icon: 'lucide:book-open',
          authority: ['admin'],
          hideInMenu: true,
        },
        name: 'TrainingRecordsLegacy',
        path: '/training/records',
        redirect: '/ledger/training',
      },
      {
        meta: {
          title: $t('page.hse.trainingRequirements'),
          icon: 'lucide:clipboard-check',
          authority: ['admin', 'hse_manager'],
          hideInMenu: true,
        },
        name: 'AssessmentManagement',
        path: '/training/assessments',
        component: () => import('#/views/training/requirements/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.trainingCertificates'),
          icon: 'lucide:badge-check',
          authority: ['admin', 'hse_manager', 'production', 'township_manager'],
        },
        name: 'CertificateManagement',
        path: '/training/certificates',
        component: () => import('#/views/training/certificates/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.trainingStats'),
          icon: 'lucide:trending-up',
          authority: ['admin', 'hse_manager'],
          hideInMenu: true,
        },
        name: 'ComprehensiveAssessment',
        path: '/training/comprehensive',
        component: () => import('#/views/training/stats/index.vue'),
      },
    ],
  },
];

export default routes;
