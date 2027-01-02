'use strict';
const fs = require('fs');
const ROOT = 'F:/HSE-PC-FRONTEND-COMPLETION-01';
const inv = JSON.parse(fs.readFileSync(`${ROOT}/evidence/pc-inventory.json`, 'utf8'));
const smoke = JSON.parse(fs.readFileSync(`${ROOT}/evidence/pc-browser-smoke.json`, 'utf8'));
const EXCL = new Set(['Authentication', 'MobileRoot', 'MwRoot', 'MobileLogin', 'Demos', 'VbenAbout']);
const pc = inv.routes.filter((r) => !EXCL.has(r.topModule));
const nonPc = inv.routes.filter((r) => EXCL.has(r.topModule));
const esc = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const L = [];
L.push('# PC-FRONTEND-INVENTORY — PC 前端全量菜单/路由/页面/模块静态清单');
L.push('');
L.push('- **任务**：`HSE-PC-FRONTEND-COMPLETION-01`');
L.push('- **基线**：仓库 `ljt8825-hash/HSE`；候选分支 `integration/hse-go-live-acceleration-03`；HEAD `6a8889649e1d0484aa800010bfd473417ada8596`；Tree `75ae5b66c65ed1cd53a1af283094761b604ee0b4`；Parent `f1517b8996484d9effd83282116a7981562f5d5e`。');
L.push('- **提取脚本**：`scripts/extract-pc-inventory.cjs`；机器可读结果 `evidence/pc-inventory.json`。');
L.push('- **提取口径**：TS AST 解析 `src/router/routes/modules/*.ts` 与 `core.ts`（23 个路由文件），解析 `src/api/**/*.ts` 的 `requestClient` 定义，解析 `server/app.js` 的 `app.use(\'/api/...\')` 挂载及局部 require 图；页面按钮来自各 `.vue/.tsx/.ts` 模板中的 `<button>` 标签。');
L.push('- **说明**：本清单是“代码中存在什么”的静态事实，不代表真实交互已通过；真实浏览器结果见 `PC-BROWSER-E2E-REPORT.md` 与 `PC-MODULE-STATUS.md`。');
L.push('');
L.push('## 1. 自动提取总量');
L.push('');
L.push('| 对象 | 数量 | 说明 |');
L.push('|---|---:|---|');
L.push(`| 路由文件 | ${inv.counts.routeFiles} | \`router/routes/modules\` 22 个 + \`core.ts\` |`);
L.push(`| 路由叶子记录 | ${inv.counts.leafRoutes} | 含动态参数路由、隐藏路由、移动原型路由 |`);
L.push(`| 去重页面组件 | ${inv.counts.uniqueComponents} | 同一组件被多路由复用（镜像页/别名页） |`);
L.push(`| PC 路由（剔除认证/移动/原型/示例内核后） | ${pc.length} | 其中静态可直达 ${pc.filter((r) => !String(r.fullPath).includes(':')).length}，带参数 ${pc.filter((r) => String(r.fullPath).includes(':')).length} |`);
L.push(`| 非 PC 路由（认证/移动/原型/示例/关于） | ${nonPc.length} | Authentication ${inv.routes.filter((r) => r.topModule === 'Authentication').length}、MobileRoot ${inv.routes.filter((r) => r.topModule === 'MobileRoot').length}、MwRoot ${inv.routes.filter((r) => r.topModule === 'MwRoot').length}、MobileLogin 1、Demos 3、VbenAbout 1；不计入 PC 首发 |`);
L.push(`| 隐藏菜单路由（全部） | ${inv.counts.routesHiddenInMenu} | 隐藏仅指 \`hideInMenu\`，不等于不可访问 |`);
L.push(`| 公共忽略鉴权路由（全部） | ${inv.counts.routesPublicIgnoreAccess} | \`meta.ignoreAccess\`，只含明确声明者 |`);
L.push(`| 前端 SDK/API 文件（含端点定义） | ${inv.counts.frontendApiFiles} | 扫描到 requestClient 端点定义 ${inv.counts.frontendEndpointDefs} 条（与后端深度扫描的 719 条一致） |`);
L.push(`| 后端挂载（app.use）带路由文件 | ${inv.counts.backendMountsWithRouteFile} | 另有无独立路由文件挂载/兼容路由 |`);
L.push(`| 后端局部 require 路由文件 | ${inv.counts.backendRouteFiles} | 静态局部图能发现的路由文件；深度扫描覆盖 154 个文件/1347 条后端路由（见 \`working/static-backend/\`） |`);
L.push(`| 后端路由（脚本直接提取） | ${inv.counts.backendRoutes} | 仅局部 require 图内可解析部分，不等同后端总数 |`);
L.push(`| 全部 Vue 视图 | ${inv.counts.allVueViews} | \`src/views\` 下 \`.vue/.tsx/.ts\` 视图/子组件统计口径见脚本 |`);
L.push(`| 未被路由直接引用的 Vue 视图（孤儿/子组件） | ${inv.counts.orphanVueViews} | 含页面子组件、弹窗组件及未挂路由页面（如 \`views/hse/reports/index.vue\`） |`);
L.push('');
L.push('## 2. PC 模块（路由顶层分组）汇总');
L.push('');
L.push('| 顶层模块 | 中文标题 | PC 叶子路由 | 菜单可见 | 隐藏 | 按钮（静态提取） | API import 引用 |');
L.push('|---|---|---:|---:|---:|---:|---:|');
const groups = new Map();
for (const r of pc) { if (!groups.has(r.topModule)) groups.set(r.topModule, []); groups.get(r.topModule).push(r); }
for (const [mod, arr] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
  L.push(`| ${mod} | ${esc(arr[0].topTitle)} | ${arr.length} | ${arr.filter((r) => !r.hideInMenu).length} | ${arr.filter((r) => r.hideInMenu).length} | ${arr.reduce((n, r) => n + (r.buttons ? r.buttons.length : 0), 0)} | ${arr.reduce((n, r) => n + (r.apiImports ? r.apiImports.length : 0), 0)} |`);
}
L.push('');
L.push('## 3. 用户指定 14 个检查范围在 PC 的实际落地映射');
L.push('');
L.push('| # | 检查范围 | PC 菜单/路由（实际代码） | 结论 |');
L.push('|---|---|---|---|');
const mapRows = [
  ['1', '安全总览', '`/overview/safety-overview`（菜单）、`/overview/leader-dashboard`；`/overview/executive-cockpit`（隐藏）、`/overview/bi`、`/overview/driver-risk-center`、`/overview/accident-analysis`、`/overview/assessment-analysis`、`/overview/notifications` 等', '有页面与部分真实 API；BI/驾驶舱/驾驶员风险中心存在 Schema 500'],
  ['2', '隐患管理', '`/hazards/list`、`/hazards/special-inspection`、`/hazards/...`（详见附表）', '页面/创建/列表/JSON 验证通过；已验收隐患闭环基线未改'],
  ['3', '巡检管理', '`/inspection/plans`、`/inspection/tasks`（检查中心另有镜像/台账页）', '页面/查询/API 可用；表单必填责任人下拉在隔离种子下无选项，写未完成'],
  ['4', '事故管理', '`/accidents`', '页面/创建/列表刷新验证通过'],
  ['5', '三违管理', '`/site/violation/records`、`/site/violation/candidates`、`/site/violation/assessment`、`/site/violation/analysis`、`/ledger/violation` 等', '记录写到达 PG/列表（POST 状态受 429 干扰）；分析/考核/候选页存在缺表缺列 500'],
  ['6', '培训管理', '`/training/plans`、`/training/records-manage`、`/training/exam-results`、`/training/certificates` 等', '计划/记录创建→PG→刷新可见；考试/证书仅只读列表'],
  ['7', '应急管理', '`/emergency/plans`、`/emergency/materials`、`/emergency/...`', '物资写入→PG→刷新可见；预案创建表单未完成；演练表缺表 500'],
  ['8', '人员管理', '`/personnel/employee`、`/personnel/profile`、`/personnel/import`、`/personnel/over-age` 等', '列表/API 可用；员工创建落库但刷新可见未取得证据；第二写路径未验证'],
  ['9', '组织机构管理', '`/personnel/departments`、`/personnel/positions`', '部门树/岗位列表真实；部门创建落库但刷新可见未取得证据；岗位因部门下拉空数据被阻塞'],
  ['10', '任务和待办', '无独立 PC 菜单/路由；`/workspace` 待办为静态示例；`/inspection/tasks` 属检查业务口径', 'PC 前端未接入 `/api/hse/todos`、`/api/hse/tasks`；后端接口存在且部分 500（路由顺序）'],
  ['11', '统计分析', '`/overview/bi`、`/overview/executive-cockpit`、`/overview/accident-analysis`、`/overview/assessment-analysis`、`/site/violation/analysis` 等', '事故/考核/领导看板真实 200；BI、驾驶舱、三违分析部分 500'],
  ['12', '报表及导出', '无独立报表中心菜单；`views/hse/reports/index.vue` 已实现但未注册路由；`/company/report-generate` 为 AI 报告；导出分散在各页', '报表中心 API_ONLY + 页面路由隔离；已在规章制度页验证真实 CSV 下载（130B 非空）'],
  ['13', '系统管理', '`/system/users`、`/system/roles`、`/system/audit` 等', '用户/角色创建→PG→刷新可见；审计日志真实有本轮操作记录'],
  ['14', '其他实际存在模块', '目标职责 HseObjectives（27 叶路由，含考核/预算/安全文化/责任书）、制度标准（6）、保险（3）、台账中心（3）、现场管理（13）、风险管控（2）、工作流（1）、通知告警、批量导入、AI 知识问答等', '部分有真实写入通过（风险清单、规章制度）；安全文化/预算等存在缺列或页面异常；其余见附表/矩阵'],
];
for (const row of mapRows) L.push(`| ${row[0]} | ${row[1]} | ${row[2]} | ${row[3]} |`);
L.push('');
L.push('## 4. PC 全部路由逐条清单（程序提取）');
L.push('');
L.push('> 字段：路径 ｜ 中文标题 ｜ 组件 ｜ 菜单 ｜ authority ｜ 模板按钮标签 ｜ 引入的前端 API 模块。按钮为模板中提取的标签，是否真正调用 API/落库须看交互矩阵与 E2E 报告。');
L.push('');
L.push('| # | 顶层模块 | 路径 | 标题 | 组件 | 菜单 | authority | 按钮（静态） | API 引入 |');
L.push('|---:|---|---|---|---|---|---|---:|---|');
let idx = 0;
for (const r of [...pc].sort((a, b) => a.topModule.localeCompare(b.topModule) || a.fullPath.localeCompare(b.fullPath))) {
  idx += 1;
  const btn = (r.buttons || []).map((b) => b.label).filter((x) => x && !x.includes('{{')).slice(0, 14).join(' / ');
  const api = (r.apiImports || []).join('<br>');
  L.push(`| ${idx} | ${r.topModule} | \`${esc(r.fullPath)}\` | ${esc(r.title)} | \`${esc(r.component)}\` | ${r.hideInMenu ? '隐藏' : '可见'} | ${esc((r.authority || []).join(','))} | ${esc(btn)} | ${esc(api)} |`);
}
L.push('');
L.push('## 5. 非 PC 路由（移动/原型/认证/示例，明确不计入 PC 首发）');
L.push('');
L.push('| 顶层模块 | 路径 | 标题 | 组件 | 性质 |');
L.push('|---|---|---|---|---|');
for (const r of nonPc.sort((a, b) => a.topModule.localeCompare(b.topModule) || a.fullPath.localeCompare(b.fullPath))) {
  let nature = '框架认证/示例';
  if (r.topModule === 'MobileRoot') nature = '移动 H5/小程序原型路由（非 PC 首发）';
  else if (r.topModule === 'MwRoot') nature = '未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀';
  else if (r.topModule === 'Demos') nature = 'Vben 内置演示页';
  L.push(`| ${r.topModule} | \`${esc(r.fullPath)}\` | ${esc(r.title)} | \`${esc(r.component)}\` | ${nature} |`);
}
L.push('');
L.push('## 6. 前端 API 文件与端点定义（节选汇总）');
L.push('');
L.push('| API 文件 | 导出函数数 | 端点定义数 | 端点示例（method path） |');
L.push('|---|---:|---:|---|');
for (const f of inv.frontendApis.sort((a, b) => (b.endpoints ? b.endpoints.length : 0) - (a.endpoints ? a.endpoints.length : 0))) {
  const eps = (f.endpoints || []).slice(0, 5).map((e) => `${e.method} ${e.url}`).join('<br>');
  L.push(`| \`${esc(f.file)}\` | ${f.exportCount || 0} | ${(f.endpoints || []).length} | ${esc(eps)} |`);
}
L.push('');
L.push('## 7. 后端挂载点（app.use 自动提取）');
L.push('');
L.push('| 挂载前缀 | 路由文件 | 该挂载下静态路由条数 |');
L.push('|---|---|---:|');
for (const m of inv.backendMounts.sort((a, b) => String(a.mount).localeCompare(String(b.mount)))) L.push(`| \`${esc(m.mount)}\` | ${esc(m.file || '')} | ${m.routeCount || 0} |`);
L.push('');
L.push('## 8. 孤儿/未挂路由的 Vue 视图（提示：含页面子组件，不等于全部废弃）');
L.push('');
L.push((inv.orphanViews || []).map((x) => `- \`${esc(typeof x === 'string' ? x : x.file || JSON.stringify(x))}\``).join('\n'));
L.push('');
L.push('## 9. 数据库与迁移（隔离库实测，非生产）');
L.push('');
L.push('- 隔离库：`127.0.0.1:55437 / test_pcfe_01`（由 `test_recheck_d_fresh` 模板克隆；本轮新建，测试后 DROP）。');
L.push('- 实测：public Base Table **201** 个，View **13** 个；`schema_migrations` 正式账本 **11** 条：`001, 005, 006, 007, 008, 009, 010, 011, 012, 013, 014`。');
L.push('- 实测缺口：运行时查询引用了隔离库不存在的表/列（如 `emergency_drills`、`hse_material_price`、`fire_equipment`、`grid_violation_candidates`、`driver_monthly`、`objective_contract_version`、`hse_safety_culture_monthly.is_deleted`、`hse_sanwei_score_monthly.is_deleted`、`hse_inspection_executions.inspector_id` 等，见 `PC-P0-P1-DEFECTS.md`），导致多个页面真实 API 500。');
L.push('');
L.push('## 10. 方法学与局限');
L.push('');
L.push('- 菜单/路由/组件/按钮/API 定义来自固定基线源码静态解析，无人工补项；菜单渲染受运行时角色 `authority` 过滤，本表列的是“代码中存在的路由全集”。');
L.push('- `server/app.js` 的 `app.use` 静态解析只能覆盖局部 require 图，不能替代后端深度路由扫描；后端全量 1347 条路由映射以 `working/static-backend/backend-routes-scanned.json` 为准。');
L.push('- 静态按钮标签不等于有效交互：必须结合 `PC-MODULE-INTERACTION-MATRIX.md` 与 `PC-BROWSER-E2E-REPORT.md`。');
L.push('- 未把 `/mobile`、`/mw` 原型、`/demos` 示例、Vben 内核 `/analytics` 计入 PC 业务完成度。');
fs.writeFileSync(`${ROOT}/PC-FRONTEND-INVENTORY.md`, L.join('\n') + '\n');
console.log('wrote', L.length, 'lines', 'pc', pc.length, 'nonpc', nonPc.length);
