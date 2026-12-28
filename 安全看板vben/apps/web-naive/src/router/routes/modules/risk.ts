import type { RouteRecordRaw } from 'vue-router';

import { $t } from '#/locales';

/**
 * 风险管控（阶段04 修复 · 还原冻结基线父子结构）
 * 父菜单：/risk（order 4，redirect 到风险清单）
 * 角色：admin / hse_manager（风险与专项检查）/ township_manager（本域风险查看）
 * 子页面：/risk/list（风险清单，已迁移）
 * 仅注册已迁移的子页面；未做其他空白二级页面。
 */
const routes: RouteRecordRaw[] = [
  {
    meta: {
      icon: 'lucide:shield-alert',
      order: 4,
      title: $t('page.hse.risk'),
      authority: [
        'admin',
        'group_admin',
        'hse_manager',
        'township_manager',
      ],
      keepAlive: true,
    },
    name: 'HseRisk',
    path: '/risk',
    redirect: '/risk/list',
    children: [
      {
        meta: {
          title: $t('page.hse.riskControl'),
          icon: 'lucide:list-checks',
          authority: [
            'admin',
            'group_admin',
            'hse_manager',
            'township_manager',
          ],
        },
        name: 'RiskControlList',
        path: '/risk/list',
        component: () => import('#/views/risk-control/index.vue'),
      },
      {
        meta: {
          title: $t('page.hse.riskMap'),
          icon: 'lucide:map',
          authority: [
            'admin',
            'group_admin',
            'hse_manager',
            'township_manager',
          ],
        },
        name: 'RiskControlMap',
        path: '/risk/map',
        component: () => import('#/views/risk-control/map.vue'),
      },
    ],
  },
];

export default routes;
