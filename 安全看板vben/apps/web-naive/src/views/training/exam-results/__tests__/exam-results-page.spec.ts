/**
 * A2 · 独立考试结果桌面端页面契约测试
 *
 * 目的：把 A2 的十项要求中「可静态验证」的部分固化为回归断言，防止后续改动悄悄退化：
 *  1) 菜单只挂在既有 /training 父菜单下（不另建重复一级菜单）
 *  2) 查询项覆盖 人员/组织/培训记录/考试类型/日期/是否合格
 *  3) 列表与统计使用同一份筛选条件（统计与下钻同源）
 *  4) 新增/编辑/详情/作废全部走真实 API，无演示数据生成
 *  5) 真实空态文案存在，失败态与空态区分
 *  6) 前端可见性严格镜像后端 EXAM_PERMISSIONS，且不出现「前端隐藏代替后端鉴权」的兜底
 *
 * 环境：node，不启动服务、不发网络请求。
 */
// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

// 兼容从仓库根目录（pnpm run test:unit）或 apps/web-naive 目录启动测试
const WEB_ROOT = process.cwd().endsWith('web-naive')
  ? process.cwd()
  : resolve(process.cwd(), 'apps/web-naive');
const PAGE = readFileSync(
  resolve(WEB_ROOT, 'src/views/training/exam-results/index.vue'),
  'utf8',
);
const ROUTE = readFileSync(
  resolve(WEB_ROOT, 'src/router/routes/modules/hse-training.ts'),
  'utf8',
);
const API = readFileSync(resolve(WEB_ROOT, 'src/api/hse/training-assessment.ts'), 'utf8');
const RECORDS = readFileSync(
  resolve(WEB_ROOT, 'src/views/training/records-manage/index.vue'),
  'utf8',
);
/** 后端权限矩阵真源（跨端一致性守卫） */
const BACKEND_ROUTE = readFileSync(
  resolve(WEB_ROOT, '../../../server/routes/training-assessment.js'),
  'utf8',
);

describe('A2-1 菜单归属：不另建重复菜单', () => {
  it('考试结果路由挂在 HseTraining.children 内，路径为 /training/exam-results', () => {
    expect(ROUTE).toContain("name: 'TrainingExamResults'");
    expect(ROUTE).toContain("path: '/training/exam-results'");
    expect(ROUTE).toContain("component: () => import('#/views/training/exam-results/index.vue')");
    // 不得出现新的 /training 级父菜单（同一模块内只允许一个 HseTraining）
    expect(ROUTE.match(/name: 'HseTraining'/g)?.length).toBe(1);
    expect(ROUTE.match(/path: '\/training'/g)?.length).toBe(1);
  });

  it('路由 authority 为 admin/hse_manager/production，且不含未开放角色', () => {
    const block = ROUTE.slice(
      ROUTE.indexOf("name: 'TrainingExamResults'") - 400,
      ROUTE.indexOf("name: 'TrainingExamResults'"),
    );
    expect(block).toContain("authority: ['admin', 'hse_manager', 'production']");
    expect(block).not.toContain('township_manager');
    expect(block).not.toContain("'hr'");
  });
});

describe('A2-2 查询项覆盖六类', () => {
  it('人员、组织、培训记录、考试类型、日期、是否合格均有筛选项', () => {
    expect(PAGE).toContain('searchForm.keyword');
    expect(PAGE).toContain('searchForm.deptId');
    expect(PAGE).toContain('searchForm.trainingRecordId');
    expect(PAGE).toContain('searchForm.assessmentType');
    expect(PAGE).toContain('searchForm.dateRange');
    expect(PAGE).toContain('searchForm.isPass');
    // 日期范围必须转成后端 DATE 口径
    expect(PAGE).toContain('msToYMD');
    expect(PAGE).toContain('date_from');
    expect(PAGE).toContain('date_to');
  });

  it('筛选值非法时不伪造条件：空值与非法日期不进入查询', () => {
    expect(PAGE).toContain('?? undefined');
  });
});

describe('A2-3 统计与列表同源', () => {
  it('统计与列表都使用 currentQuery() 的同一份条件', () => {
    expect(PAGE).toContain('function currentQuery()');
    expect(PAGE).toContain('listExamResults({');
    expect(PAGE).toContain('...currentQuery(),');
    expect(PAGE).toContain('getExamStats(currentQuery())');
    // 统计不得单独裸调 getExamStats()（那会退化为全量口径）
    expect(PAGE).not.toMatch(/getExamStats\(\s*\)/);
  });
});

describe('A2-4 操作闭环全部走真实 API，无演示数据', () => {
  it('详情/新增/编辑/作废分别调用真实接口', () => {
    expect(PAGE).toContain('getExamResult(row.id)');
    expect(PAGE).toContain('createExamResult(payload');
    expect(PAGE).toContain('updateExamResult(editingId.value, payload)');
    expect(PAGE).toContain('deleteExamResult(row.id)');
  });

  it('不得在前端生成演示/兜底成绩', () => {
    expect(PAGE).not.toMatch(/demoData|mockData|MOCK_|Math\.random\(\)/);
    // 空态不得用 0 行数据伪造统计
    expect(PAGE).toContain("if (statsError.value) return '-'");
  });

  it('不提交 created_by_id / 操作人字段（操作人由服务端派生）', () => {
    expect(PAGE).not.toContain('created_by_id:');
    expect(PAGE).not.toContain('operator');
    expect(PAGE).toContain('操作人由服务端从认证态派生');
  });
});

describe('A2-5 真实空态与失败态区分', () => {
  it('空态文案存在，且只在请求成功 0 行时展示', () => {
    expect(PAGE).toContain('isTrueEmpty');
    expect(PAGE).toContain('暂无考试结果');
    expect(PAGE).toContain("status === 'empty'");
    expect(PAGE).toContain('加载失败，请点击刷新重试');
  });
});

describe('A2-6 前端可见性镜像后端权限矩阵', () => {
  it('编辑/作废仅 admin+hse_manager，登记含 production（与后端一致）', () => {
    expect(PAGE).toContain("hasRole('admin', 'hse_manager', 'production')"); // create
    expect(PAGE).toContain("hasRole('admin', 'hse_manager')"); // update / delete
    // 编辑不得开放给 production
    expect(PAGE).not.toContain("hasRole('admin', 'hse_manager', 'production', 'hr')");
  });

  it('后端权限矩阵与前端镜像逐项一致（跨端漂移守卫）', () => {
    const read = BACKEND_ROUTE.match(/read: \[([^\]]+)\]/)?.[1]?.replace(/['\s]/g, '');
    const create = BACKEND_ROUTE.match(/create: \[([^\]]+)\]/)?.[1]?.replace(/['\s]/g, '');
    const update = BACKEND_ROUTE.match(/update: \[([^\]]+)\]/)?.[1]?.replace(/['\s]/g, '');
    const remove = BACKEND_ROUTE.match(/remove: \[([^\]]+)\]/)?.[1]?.replace(/['\s]/g, '');
    expect(read).toBe('admin,hse_manager,production,hr');
    expect(create).toBe('admin,hse_manager,production');
    expect(update).toBe('admin,hse_manager');
    expect(remove).toBe('admin,hse_manager');
    // 页面镜像：create 用三分支集合，update/remove 用两分支集合
    expect(PAGE).toContain("hasRole('admin', 'hse_manager', 'production')");
    expect(PAGE).toContain("const canUpdate = computed(() => hasRole('admin', 'hse_manager'))");
    expect(PAGE).toContain("const canDelete = computed(() => hasRole('admin', 'hse_manager'))");
  });

  it('前端不做越权兜底：不自行按组织过滤、不传 org_unit_id 绕过', () => {
    expect(PAGE).not.toContain('org_unit_id');
    expect(PAGE).not.toContain('orgUnitIds');
  });
});

describe('A2-7 API 客户端封装齐备', () => {
  it('包含 options/统计/列表/详情/新增/编辑/删除七个函数', () => {
    for (const fn of [
      'listExamResults',
      'getExamStats',
      'getExamResultOptions',
      'getExamResult',
      'createExamResult',
      'updateExamResult',
      'deleteExamResult',
    ]) {
      const declared =
        API.includes(`export function ${fn}`) ||
        API.includes(`export async function ${fn}`);
      expect(declared, `API 客户端缺少 ${fn}`).toBe(true);
    }
    expect(API).toContain("`${BASE}/exam-results/options`");
    expect(API).toContain('dept_id?: number | string');
    expect(API).toContain('date_from?: string');
    expect(API).toContain('date_to?: string');
  });
});

describe('A2-8/9 培训记录详情：关联独立结果 + 内嵌字段不被误认', () => {
  it('详情抽屉读取并展示关联独立考试结果', () => {
    expect(RECORDS).toContain('listExamResultsByTrainingRecord');
    expect(RECORDS).toContain('title="独立考试结果"');
  });

  it('培训记录内嵌历史考试字段显式标注为「历史字段」，不与独立结果混淆', () => {
    expect(RECORDS).toContain('内嵌考试结果（历史字段）');
    expect(RECORDS).toContain('内嵌分数（历史字段）');
    expect(RECORDS).toContain('两者互不影响、不互相回填');
    // 培训记录列表列名不得再叫「考试结果」（避免被当成独立结果）
    expect(RECORDS).toContain("title: '培训结果'");
  });
});
