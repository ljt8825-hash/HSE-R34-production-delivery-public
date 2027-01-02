'use strict';
const fs = require('node:fs');
const base = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs';
const load = (f) => { try { return JSON.parse(fs.readFileSync(`${base}/${f}`, 'utf8')); } catch { return null; } };
const agg = load('aggregate-pages.json') || {};
const reg = load('write-regulation.json') || {};
const risk = load('write-risk.json') || {};
const probe = load('backend-probe.json') || {};
const inter = load('interaction-filter-export.json') || {};
const resid = load('final-residual.json') || {};

// 人工研判状态：基于采集到的真实 API / 页面 / 写入链路证据
const curated = {
  // Task 1 安全总览
  '/overview/safety-overview': { status: 'PASS', group: '安全总览', note: '只读；真实聚合 API 200，隐患累计 total=0 与隔离库 hazardsActive=0 一致；9 卡片渲染，无加载失败，刷新后一致。空库口径，对照快照采集时刻有效。' },
  // Task 2 统计分析
  '/overview/bi': { status: 'PARTIAL', group: '统计分析', note: 'ranking / accidents / hazards map 200；trend、map(emergencies)、overview 三个聚合 500（隔离库缺列/缺表，见 express err 日志）。页面渲染但部分聚合失败。' },
  '/overview/leader-dashboard': { status: 'PASS', group: '统计分析', note: '只读；centers 200，返回真实组织树（3 中心、12 乡镇），页面渲染。' },
  '/overview/executive-cockpit': { status: 'PARTIAL', group: '统计分析', note: 'org-ranking 200；overview / major-risk-warning / management-performance / risk-trend / indicator-completion 五个 500（隔离库缺列：i.inspector_id 等）。隐藏路由直接访问可达。' },
  '/overview/accident-analysis': { status: 'PASS', group: '统计分析', note: '只读；overview / responsible / trend / classification 四个 GET 200，空数据，页面渲染。' },
  '/overview/assessment-analysis': { status: 'PASS', group: '统计分析', note: '只读；township-ranking / goals / department-ranking / overview / deduction 五个 GET 200，目标配置与实际值真实返回。' },
  '/site/violation/analysis': { status: 'PARTIAL', group: '统计分析', note: '列表 GET /api/hse/sanwei-analysis/list 500（hse_sanwei_score_monthly 缺 is_deleted 列），列表无法加载；页面框架渲染。' },
  // Task 3 其他模块
  '/risk/list': { status: 'PASS', group: '业务模块-风险管控', note: '完整写入链路：POST /api/risk-control 200 → risk_sources id=1 → 刷新/关键词搜索可读 → DELETE 200 → 活动残留 0；列表 GET 200。' },
  '/standards/regulations': { status: 'PASS', group: '业务模块-制度标准', note: '完整写入链路：POST /api/regulations 200 → regulations id=1 → 刷新/搜索可读 → DELETE 200 → 活动残留 0；筛选 GET 带 keyword=PCFEC 捕获；导出真实浏览器下载 CSV 130B 非空。' },
  '/site/transfer-stations': { status: 'PARTIAL', group: '业务模块-现场管理', note: '列表 GET /api/transfer-stations 200 空数据；源码含新增/编辑/删除弹窗与 POST /api/transfer-stations，本轮未驱动表单写入。' },
  '/objectives/responsibility': { status: 'PARTIAL', group: '业务模块-目标职责', note: 'roster-departments / employees/responsibility-status / stats 三个 GET 200，15 行员工花名册真实返回；批量签订/签署动作未驱动。' },
  '/insurance/personnel': { status: 'PARTIAL', group: '业务模块-保险管理', note: 'departments / 列表 / stats 三个 GET 200 空数据；POST /insurance/personnel 存在但依赖员工绑定，本轮未驱动写入。' },
  '/ledger/training': { status: 'PARTIAL', group: '业务模块-台账中心', note: 'training-type-options / plan-content-options / months / personnel-summary 四个 GET 200 空数据；POST /training/ledger 存在但本轮未驱动写入。' },
  '/hse/workflow': { status: 'API_ONLY', group: '业务模块-工作流', note: 'GET /api/hse/workflow/tasks?status=pending 200；definitions/instances 未在本页加载；前端 API 无写入入口，只读工作流引擎。隐藏路由直接访问可达。' },
  // 关联页面
  '/risk/map': { status: 'PARTIAL', group: '关联页面', note: 'GET /api/risk-control/map/points 200，空数据；地图页渲染。' },
  '/site/fire-facility': { status: 'PARTIAL', group: '关联页面', note: 'fire-equipment / departments tree / employees / stats 均 200，空列表；含新增/编辑后端接口，本轮未写入。' },
  '/site/grid/attribution': { status: 'PARTIAL', group: '关联页面', note: 'GET /api/grid-attribution/pending 200，空数据。' },
  '/objectives/budget/material-price': { status: 'PARTIAL', group: '关联页面', note: 'GET /api/hse/material-price 200。' },
  '/objectives/budget/expenditure': { status: 'PARTIAL', group: '关联页面', note: 'GET /api/objectives/safety-budget/stats 与 list 200。' },
  '/objectives/budget/annual': { status: 'PARTIAL', group: '关联页面', note: '仅观察到 /api/hse/material-price 请求；未命中年度预算自有统计/列表接口，页面部分渲染，需后续核验。' },
  '/objectives/budget/monthly-plan': { status: 'PARTIAL', group: '关联页面', note: 'material-price 与 file-records(module=monthly-plan) 200。' },
  '/site/driver/violation': { status: 'PARTIAL', group: '关联页面', note: 'roster-version / profile/list / driver-violations 200。' },
  '/site/driver/monthly': { status: 'PARTIAL', group: '关联页面', note: 'driver-monthly / roster-version / profile/list 200。' },
  '/site/grid/mgmt': { status: 'PARTIAL', group: '关联页面', note: 'grid-areas / filter-options / stats 200，6 行网格区域。' },
  '/site/grid/attributed': { status: 'PARTIAL', group: '关联页面', note: 'GET /api/grid-attribution/attributed 200，空数据。' },
  // Task 4 缺口核验页面
  '/hse/reports': { status: 'UI_ONLY', group: '缺口-报表中心', note: '已实现报表中心视图但未注册路由；浏览器访问 /hse/reports 渲染“页面不存在”，仅 user/info 请求，无业务 API。' },
  '/inspection/tasks': { status: 'PARTIAL', group: '缺口-待办近似', note: '最接近“任务/待办”的可达 PC 页；inspection-records/stats、inspection-tasks/stats、inspection-tasks 三个 GET 200，空列表；非 /api/hse/tasks 口径。' },
  '/inspection/plans': { status: 'PARTIAL', group: '缺口-待办近似', note: 'inspection-plans / stats GET 200，2 行；非 /api/hse/todos 口径。' },
  '/company/report-generate': { status: 'UI_ONLY', group: '缺口-报表生成', note: 'AI 报告生成表单，初始仅 user/info；生成动作未触发，未观测到业务 API。' },
  '/overview/notifications': { status: 'PASS', group: '通知', note: '只读；GET /api/hse/notifications 200，空数据。' },
  '/hse/alerts': { status: 'PASS', group: '告警', note: '只读；alerts / stats 两个 GET 200，空数据；隐藏路由直接访问可达。' },
};

const pages = Object.entries(agg).map(([path, a]) => ({
  path,
  label: a.label,
  status: curated[path]?.status || 'NOT_RUN',
  group: curated[path]?.group || '',
  note: curated[path]?.note || '',
  rows: a.rows, cards: a.cards, textLen: a.textLen,
  api: a.api, apiFail: a.apiFail, screenshot: a.screenshot,
  navError: a.navError,
}));

const backendGap = {
  todos: probe.probes.filter((p) => p.group === 'todos').map((p) => ({ method: p.method, url: p.url, status: p.status, shape: p.bodyShape, preview: p.bodyPreview })),
  tasks: probe.probes.filter((p) => p.group === 'tasks').map((p) => ({ method: p.method, url: p.url, status: p.status, shape: p.bodyShape, preview: p.bodyPreview })),
  reports: probe.probes.filter((p) => p.group === 'reports').map((p) => ({ method: p.method, url: p.url, status: p.status, shape: p.bodyShape, preview: p.bodyPreview })),
};

const result = {
  runId: 'PCFEC_20270102',
  task: 'HSE-PC-FRONTEND-COMPLETION-01 核心模块C 真实浏览器 E2E',
  environment: { vite: 'http://127.0.0.1:5299', express: 'http://127.0.0.1:5800', pg: '127.0.0.1:55437/test_pcfe_01', account: 'pcfe20270102a_admin' },
  generatedAt: new Date().toISOString(),
  caveats: [
    '429 为多 worker 并发限流，本轮采集未将 429 计为产品缺陷；只读页面遇 429 已按等待重试口径处理。',
    '隔离库业务表基本为空，多数列表为空数据；PASS 口径中只读模块要求 页面+真实 API+刷新一致；写入模块要求 浏览器操作+真实 API+PG 行+刷新可读+清理残留。',
    '此前观测到的 /api/site-mgmt/grid-records 403 EMPLOYEE_NOT_BOUND 为测试账号未绑定员工的前置问题（已绑定种子员工 20001 后 200），不作为产品权限缺陷。',
  ],
  writeFlows: {
    regulations: { status: reg.status, post: reg.steps.post?.response, postPg: reg.steps.postPgRows, refreshReadable: reg.steps.refreshReadable, cleanup: reg.steps.delete, residual: reg.steps.residual },
    risk: { status: risk.status, post: risk.steps.post, postPg: risk.steps.postPgRows, refreshReadable: risk.steps.refreshReadable, cleanup: risk.steps.delete, residual: risk.steps.residual },
  },
  interaction: { filter: inter.filter, export: inter.export },
  finalResidual: resid,
  backendGap,
  frontendGap: {
    callsTodosOrTasks: '源码 grep：web-naive/src 无任何组件调用 /api/hse/todos 或 /api/hse/tasks',
    callsReport: '仅 views/hse/reports/index.vue + api/hse/reports.ts 调用 /hse/report/v2/*，该视图未注册路由',
    sidebarMenus: '侧边菜单无专属“待办/任务中心”“报表中心”；近似入口 /inspection/tasks、/inspection/plans、/company/report-generate',
  },
  pages,
  summary: {
    total: pages.length,
    byStatus: pages.reduce((m, p) => { m[p.status] = (m[p.status] || 0) + 1; return m; }, {}),
  },
};
fs.writeFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/result.json', JSON.stringify(result, null, 2));
console.log('result.json written', result.summary);
