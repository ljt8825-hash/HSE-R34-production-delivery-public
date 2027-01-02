'use strict';
const fs = require('fs');
const ROOT = 'F:/HSE-PC-FRONTEND-COMPLETION-01';
const smoke = JSON.parse(fs.readFileSync(`${ROOT}/evidence/pc-browser-smoke.json`, 'utf8'));
const recheck = JSON.parse(fs.readFileSync(`${ROOT}/evidence/pc-browser-smoke-recheck.json`, 'utf8'));
const reMap = new Map(recheck.results.map((r) => [r.route, r]));
const esc = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const L = [];
L.push('# PC-BROWSER-E2E-REPORT — PC 全量浏览器冒烟 + 核心模块真实交互验收');
L.push('');
L.push('- **任务**：`HSE-PC-FRONTEND-COMPLETION-01`');
L.push('- **基线**：`ljt8825-hash/HSE` / `integration/hse-go-live-acceleration-03` / HEAD `6a8889649e1d0484aa800010bfd473417ada8596` / Tree `75ae5b66c65ed1cd53a1af283094761b604ee0b4` / Parent `f1517b8996484d9effd83282116a7981562f5d5e`');
L.push('- **环境（本机隔离，非生产）**：Vite `http://127.0.0.1:5299`（从固定基线 worktree 启动）；Express `http://127.0.0.1:5800`；PostgreSQL `127.0.0.1:55437`，隔离库 `test_pcfe_01`（由官方 bootstrap 模板 `test_recheck_d_fresh` 克隆，本轮新建；测试后 DROP）。');
L.push('- **测试账号**：`pcfe20270102a_admin`（admin，本轮在隔离库自建；为验证依赖员工绑定的接口，绑定种子员工 20001，随后 `grid-records` 由 403 转为 200）。');
L.push('- **浏览器**：Google Chrome（headless，Playwright Core 1.61.1），视口 1440×900，真实 UI 登录（含滑块验证），真实页面点击/填写。');
L.push('- **原始证据**：全量冒烟 `evidence/pc-browser-smoke.json`（102 路由逐条）、补测 `evidence/pc-browser-smoke-recheck.json`；日志 `logs/pc-browser-smoke.log`、`logs/pc-browser-smoke-recheck.log`、`logs/express-5800.err.log`；截图 `screenshots/smoke/`（102 张 JPEG）+ 各模块 `working/e2e-{a,b,c}/screenshots/`。');
L.push('');
L.push('## 1. 本轮实测结论摘要');
L.push('');
L.push('1. **PC 静态路由全部可打开**：102 条无参数 PC 路由逐条真实登录后访问，0 条导航失败、0 条被踢回登录、0 条空白无 API；另有 3 条带参数详情路由需业务 ID，本轮未做独立冒烟（见 §5）。');
L.push('2. **但“能打开”不等于“能交互/数据正确”**：原样冒烟有 17 条路由出现真实接口 ≥400，其中 7 条为本轮测试前置/并发限流造成（4 条 `grid-records` 403 因测试账号未绑定员工，绑定后补测 200；3 条 `/api/user/info` 429 并发限流，复测 200），**其余 10 条为真实 500**（见 §3）。另有 3 条预算页面渲染时抛出 JS 运行时异常（Object），页面可见但交互健壮性存疑。');
L.push('3. **核心模块真实写入闭环**（浏览器填写/点击→真实 API→隔离 PG 行→刷新可见→清理）：');
L.push('   - 通过：隐患、事故、培训计划/培训记录、系统用户、系统角色、规章制度、风险清单。');
L.push('   - 部分完成：三违记录（到达 PG 与列表/详情，但并发 429 下未干净捕获 POST 200 状态）、应急物资（通过）与应急预案（未完成）、员工（PG 落库但刷新可见性未取得证据）、部门（PG 落库但刷新可见性未取得证据）。');
L.push('   - 被阻塞/未驱动：巡检计划/任务（必填责任人下拉空）、岗位（所属部门下拉无数据）。');
L.push('4. **未发现可用性通过但数据伪造**：本轮每条 PASS 都以隔离 PG 实际行和刷新为证；没有用 API-only、单元测试或静态页面代替浏览器交互。');
L.push('5. **未做全模块全部按钮**：全量 102 页冒烟覆盖页面/真实加载接口/按钮静态存在；逐按钮、逐状态流转（编辑/删除/退回/关闭/复查/导出）只有部分模块实测，未测项在 `PC-MODULE-STATUS.md` 明确标 NOT_RUN/PARTIAL。');
L.push('');
L.push('## 2. 全量冒烟结果（102 条 PC 静态路由）');
L.push('');
L.push('| 指标 | 数值 |');
L.push('|---|---:|');
L.push('| 访问路由 | 102 |');
L.push('| 成功打开（无导航错误/未跳登录/非空白） | 102 |');
L.push('| 初始含 API ≥400 的路由 | 17 |');
L.push('| 其中经补测证明为测试前置/限流（403 未绑定 4 + 429 并发 3） | 7 |');
L.push('| 真实 API 500 路由（最终仍失败） | 10 |');
L.push('| API 200 但渲染时抛出 JS 运行时异常（Object） | 3 |');
L.push('| 最终干净路由（无 4xx/5xx、无 pageerror） | 89 |');
L.push('');
L.push('> 429 说明：多个验收 worker 共用同一出口 IP，触发 `/api` 限流（500/15min 与 `/api/user/info` 429）；这属于本轮测试并发前置，不计为产品缺陷。补测采用单会话、间隔 2.5 秒并遇 429 等 20 秒重试。');
L.push('');
L.push('## 3. 真实失败/降级路由清单');
L.push('');
L.push('| 路由 | 页面标题 | 失败接口（method status path） | 根因（服务端日志证据） | 分级 |');
L.push('|---|---|---|---|---|');
const failNotes = [
  ['/overview/bi', 'BI 分析', 'GET 500 /api/hse/bi/overview、/bi/trend、/bi/map?type=emergencies', '隔离库 Schema 缺表/列（`emergency_drills`、`driver_monthly`、`date ~~ unknown` 等）', 'P1'],
  ['/overview/executive-cockpit', '领导驾驶舱', 'GET 500 /api/hse/executive-cockpit/overview、major-risk-warning、management-performance、risk-trend、indicator-completion', '缺表/列：`hse_assessment_model_version`、`objective_contract_version` 等', 'P1'],
  ['/overview/driver-risk-center', '驾驶员风险中心', 'GET 500 /drivers、/overview', '`driver_monthly` / `roster_department` / `d.org_unit_id` 等缺表缺列', 'P1'],
  ['/site/violation/candidates', '三违候选', 'GET 500 /api/grid-violation-candidates', '`grid_violation_candidates` 表不存在', 'P1'],
  ['/site/violation/analysis', '三违分析', 'GET 500 /api/hse/sanwei-analysis/list', '`hse_sanwei_score_monthly.is_deleted` 列不存在', 'P1'],
  ['/site/violation/assessment', '三违考核', 'GET 500 /api/hse/violation-assessment/list', '`violation_records.town` 列不存在', 'P1'],
  ['/objectives/safety-culture（含 mirror）', '安全文化建设', 'GET 500 /api/hse/safety-culture/list', '`hse_safety_culture_monthly.is_deleted` 列不存在', 'P1'],
  ['/objectives/assessment-scoring（含 mirror）', '月度考核评分', 'GET 500 /api/hse/violation-assessment/list', '`violation_records.town` 列不存在', 'P1'],
  ['/objectives/assessment-monthly/mirror/violation-analysis', '三违分析镜像', 'GET 500 /api/hse/sanwei-analysis/list', '同上 `hse_sanwei_score_monthly.is_deleted`', 'P1'],
  ['/objectives/assessment-monthly/mirror/safety-culture', '安全文化镜像', 'GET 500 /api/hse/safety-culture/list', '同上 `hse_safety_culture_monthly.is_deleted`', 'P1'],
  ['/objectives/budget/material-price', '物资价格库', 'API 200 但 pageerror（Object）', '空数据下渲染/响应消费存在未捕获异常（截图页面仍显示分类与空态）', 'P2'],
  ['/objectives/budget/annual', '年度预算', 'API 200 但 pageerror（Object）；仅观测到 material-price 请求', '同上；且自有预算列表/统计接口未命中，需确认是否漏接', 'P2'],
  ['/objectives/budget/monthly-plan', '月度购买计划', 'API 200 但 pageerror（Object）', '同上', 'P2'],
];
for (const f of failNotes) L.push(`| \`${f[0]}\` | ${f[1]} | ${f[2]} | ${f[3]} | ${f[4]} |`);
L.push('');
L.push('> 另有服务端日志确认、但在本轮页面冒烟中未直接触发或页面可降级的缺表缺列（来自应急/消防/驾驶员写入或初始化）：`emergency_drills`、`hse_material_price`、`fire_equipment`、`hse_assessment_category_limit`、`driver_violation`、`driver_three_violation`、`driver_assessment`、`driver_monthly`、`objective_contract_version`、`hse_assessment_model_version`、`employee.id_card`、`rlc.color_code`、`t.expiry_status`、`emp.id_card`、`commercial_end`、`annual_plan_total`、`system_settings` 等；详见 `PC-P0-P1-DEFECTS.md`。');
L.push('');
L.push('## 4. 核心模块真实交互 E2E（浏览器操作→API→Express→Service→隔离 PG→刷新/清理）');
L.push('');
L.push('### 4.1 汇总矩阵');
L.push('');
L.push('| 模块 | 子页面/操作 | 浏览器真实操作 | API 证据 | PG 表/行 | 刷新可见 | 清理后本前缀残留 | 本轮状态 | 责任 worker 证据 |');
L.push('|---|---|---|---|---|---|---|---|---|');
const rows = [
  ['隐患管理', '`/hazards/list` 新增+查询+刷新+详情', '填写隐患类型/风险等级/位置/检查时间/描述/整改措施并保存', '`POST /api/hazards` 200 code=0', '`public.hazards` 1 行', '是（按描述查询命中）', '0（DB 兜底删本前缀）', 'PASS', '`working/e2e-a/REPORT.md`'],
  ['巡检-检查计划', '`/inspection/plans` 列表/新建', '打开新建表单；必填责任人下拉无选项，未提交', '`GET`/统计/列表 200；写未触发', '`inspection_plan` 0', '—', '0', 'PARTIAL', '`e2e-a/REPORT.md` §2'],
  ['巡检-检查任务', '`/inspection/tasks` 列表/新建', '打开新建表单；负责人下拉无选项，未提交', '列表/统计 200；写未触发', '`inspection_task` 0', '—', '0', 'PARTIAL', '`e2e-a/REPORT.md` §3'],
  ['事故管理', '`/accidents` 新增+查询+刷新', '填写事故标题/时间/当事人/描述并保存', '`POST /api/accidents` 200 code=0', '`public.accidents` 1 行', '是', '0', 'PASS', '`e2e-a/REPORT.md` §4'],
  ['三违记录', '`/site/violation/records` 新增+列表+详情抽屉', '填写类型/等级/来源/日期/描述并保存', 'POST 到达后端并落库；并发 429 干扰未干净捕获 200 响应', '`public.violation_records` 1 行', '是', '0（DB 兜底删本前缀）', 'PARTIAL', '`e2e-a/REPORT.md` §5'],
  ['培训计划/记录', '`/training/plans`、`/training/records-manage` 新增+刷新', '填写并保存计划与记录', '`POST /api/training/plans` 200；`POST /api/training/records` 200', '`training_plans`、`training_records` 各 1 行', '是', '0（DB 按前缀硬删除）', 'PASS', '`e2e-b/REPORT.md`'],
  ['培训考试/证书', '`/training/exam-results`、`/training/certificates` 列表查询', '真实打开/查询/筛选，未写入', '`GET /api/training-assessment/exam-results`、`GET /api/training/records` 200', '`assessment_records`、`certificates`', '列表真实渲染', '—', 'PARTIAL（只读）', '`e2e-b/REPORT.md`'],
  ['应急-物资', '`/emergency/materials` 新增+刷新+删除', '填写物资并保存', '`POST /api/emergency/materials` 200', '`emergency_materials` 1 行', '是', '0（UI 软删 + DB 硬删）', 'PASS（子项）', '`e2e-b/REPORT.md`'],
  ['应急-预案', '`/emergency/plans` 列表/新建', '打开创建弹窗；未成功持久化', '未取得 POST 2xx', '0 行', '—', '0', 'BLOCKED（子项）', '`e2e-b/result.json`'],
  ['人员管理', '`/personnel/employee` 新增；profile/import/over-age 只读', '填写员工并保存', '`POST /api/hse/employee/employees` 200', '`employee` 1 行(id 20005)', '否（等待窗口内列表未显示）', '0', 'PARTIAL', '`e2e-b/REPORT.md`'],
  ['组织机构', '`/personnel/departments` 新增；`/positions` 查询/新增', '新建根部门；岗位部门下拉无数据无法提交', '`POST /api/hse/employee/departments` 200', '`department` 1 行', '否（组织树等待窗口未显示新节点）', '0', 'PARTIAL', '`e2e-b/REPORT.md`'],
  ['系统-用户/角色', '`/system/users`、`/system/roles` 新增+刷新', '填写用户、角色并保存', '`POST /api/core/users` 201；`POST /api/core/roles` 200', '`users` 1 行、`roles` 1 行', '是', '0', 'PASS', '`e2e-b/REPORT.md`'],
  ['系统-审计', '`/system/audit` 列表', '真实打开/查询', '`GET /api/hse/audit/logs` 200', '`sys_operation_log` 10 行', '是（含本轮 create 记录）', '审计流水保留至隔离库 DROP', 'PASS（只读）', '`e2e-b/REPORT.md`'],
  ['安全总览', '`/overview/safety-overview` 只读+刷新', '真实打开/刷新', '`GET /api/hse/safety-overview/summary?year=2027` 200', '`public.hazards` 统计对照（0）', '一致', '—', 'PASS（只读）', '`e2e-c/REPORT.md` §2'],
  ['统计分析', '`/overview/leader-dashboard`、accident-analysis、assessment-analysis', '真实打开/刷新；空库渲染', '真实 API 200（leader centers/accident overview/...）', '`accidents`/`hse_org_unit` 等', '是', '—', 'PASS（只读）', '`e2e-c/REPORT.md` §3'],
  ['统计分析', '`/overview/bi`、`/overview/executive-cockpit`、`/site/violation/analysis`', '真实打开/刷新', '部分 500（见 §3）', '—', '部分失败', '—', 'PARTIAL', '`e2e-c/REPORT.md` §3'],
  ['规章制度', '`/standards/regulations` 新增+查询+筛选+导出+删除', '填写保存；搜索 `PCFEC`；点击导出下载 CSV', '`POST /api/regulations` 200；`GET ...keyword=PCFEC` 200；`DELETE /api/regulations/1` 200', '`regulations` 1 行', '是', '0（活动，软删行随隔离库 DROP）', 'PASS', '`e2e-c/REPORT.md` §4'],
  ['风险清单', '`/risk/list` 新增+搜索+刷新+删除', '填写保存；列表搜索命中', '`POST /api/risk-control` 200；`DELETE /api/risk-control/1` 200', '`risk_sources` 1 行', '是', '0（活动，软删行随隔离库 DROP）', 'PASS', '`e2e-c/REPORT.md` §4'],
  ['其他关联页', '转运站、责任书、保险、培训台账、工作流、消防、驾驶员、网格等 20+ 页', '真实打开/列表查询；写入未驱动', '主要列表 API 200（部分 500 已单列）', '对应各表', '列表真实', '—', 'PARTIAL', '`e2e-c/REPORT.md` §4'],
  ['任务和待办', '无 PC 页面', '无入口可点；`/workspace` 待办是硬编码示例', '后端 `/api/hse/todos`、`/tasks` 200；`/tasks/pending|overdue|inspection` 500', '—', '—', '—', 'API_ONLY', '`e2e-c/REPORT.md` §5'],
  ['报表中心', '无注册路由；`views/hse/reports/index.vue` 未挂路由', '直访 `/hse/reports` 显示“页面不存在”', '后端 `/api/hse/report/v2/*` 200；`/api/hse/reports` 404', '—', '—', '—', 'API_ONLY（视图孤立）', '`e2e-c/REPORT.md` §5'],
];
for (const r of rows) L.push('| ' + r.join(' | ') + ' |');
L.push('');
L.push('### 4.2 测试数据与清理');
L.push('');
L.push('- 唯一 RUN_ID：`PCFEA_20270102`（A）、`PCFEB_20270102`（B）、`PCFEC_20270102`（C）。所有写入均用此前缀。');
L.push('- 各 worker 收尾计数：A 各表本前缀 0；B 目标表 `prefixActive=0`，基线 total 恢复为 department=1 / position=22 / employee=5 / users=10 / roles=3；C 活动残留 0（软删行与 version/event/audit 快照仍存在）。');
L.push('- 全库前缀扫描：`evidence/test-data-residual.json`（清理后仍有软删/版本/事件/审计/登录尝试等 204 条命中，分布在 8 张表），因此最终通过 **DROP 本轮新建隔离库 `test_pcfe_01`** 达成全库无残留；见 `evidence/DB-CLEANUP.md`。');
L.push('');
L.push('## 5. 未运行 / 未覆盖（NOT_RUN）');
L.push('');
L.push('- 3 条带参数详情路由：`/hse-advanced/risk-profile/:employeeId`、`/hazards/special-inspection/:id`、`/inspection/tasks/detail/:id` 未做独立浏览器冒烟（需先有真实 ID 的业务列表进入；巡检详情因写阻塞未生成任务）。');
L.push('- 全模块逐按钮/逐状态操作（编辑、删除、审核、退回、整改、关闭、导出）未逐一验证；仅执行了上表列出的操作。');
L.push('- 非管理员角色（production/township_manager/grid_inspector/viewer 等）的真实登录、菜单可见性、API 403 与行级数据范围拒绝：**NOT_VERIFIED/NOT_RUN**；本轮只有 admin 账号实际登录，权限结论仅来自“未登录重定向”与源码静态线索。');
L.push('- 生产库、生产部署、生产迁移、生产重启/切流/回滚：NOT_RUN（明确禁止）。');
L.push('- 浏览器真实导出：仅规章制度 CSV 实测（130 字节、非空），其余页面导出按钮未逐一实测。');
L.push('');
L.push('## 6. 全量冒烟逐路由明细（102 条，按模块）');
L.push('');
L.push('> “初始”列是首轮冒烟观测；“最终”列已结合补测修正 403/429 测试前置并标注真实 500/JS 异常。rows=页面可识别表格行数（非 Naive 卡片表格可能为 0）；按钮=可见按钮标签数；API=路径以 `/api/` 开头的真实后端请求数（已剔除 `/src/api/*.ts` 模块请求）。');
L.push('');
const groups = new Map();
for (const r of smoke.results) { if (!groups.has(r.module)) groups.set(r.module, []); groups.get(r.module).push(r); }
for (const [mod, arr] of groups) {
  L.push(`### ${mod}（${arr[0].moduleTitle || mod}）`);
  L.push('');
  L.push('| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |');
  L.push('|---|---|---|---|---:|---:|---:|---|---|');
  for (const r of arr) {
    const realApis = (r.apiSample || []).filter((a) => a.path.startsWith('/api/'));
    const rc = reMap.get(r.path);
    let final = 'OK';
    let note = '';
    if (rc) {
      if ((rc.apiFail || []).length) final = `FAIL(API ${rc.apiFail.map((x) => x.status).join(',')})`;
      else if ((rc.pageErrors || []).length) { final = 'OK+JS_EXCEPTION'; note = `pageerror:${(rc.pageErrors || []).join(',')}`; }
      else final = 'OK（补测修正）';
      if (r.apiFail && r.apiFail.some((x) => x.status === 403 || x.status === 429)) note = note ? note + '；初测403/429为测试前置' : '初测403/429为测试前置';
    } else if ((r.apiFail || []).length) { final = `FAIL(API ${[...new Set(r.apiFail.map((x) => x.status))].join(',')})`; }
    else if ((r.pageErrors || []).length) { final = 'OK+JS_EXCEPTION'; note = `pageerror:${[...new Set(r.pageErrors)].join(',')}`; }
    const empties = [...new Set([...(r.foundEmpty || []), ...((r.errWords || []).filter((w) => ['加载失败', '请求失败', '页面不存在', '无权限访问'].includes(w)) )])].join('/');
    L.push(`| \`${esc(r.path)}\` | ${esc(r.title)} | ${realApis.length}(${r.apiFail ? r.apiFail.length : 0}) | ${final} | ${(r.buttons || []).length} | ${r.rows || 0} | ${r.textLen || 0} | ${esc(empties)}${note ? '；' + esc(note) : ''} | \`${esc(r.screenshot)}\` |`);
  }
  L.push('');
}
fs.writeFileSync(`${ROOT}/PC-BROWSER-E2E-REPORT.md`, L.join('\n') + '\n');
console.log('wrote lines', L.length, 'bytes', Buffer.byteLength(L.join('\n')));
