/* 由 backend-mapping.json 生成 BACKEND-STATIC-MAPPING.md（只读，数值来自 JSON） */
'use strict';
const fs = require('fs');
const path = require('path');

const DIR = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/static-backend';
const data = JSON.parse(fs.readFileSync(path.join(DIR, 'backend-mapping.json'), 'utf8'));
const { summary, mapping, broken, apiOnly } = data;

const uniq = (a) => [...new Set(a.filter(Boolean))];
const md = [];
const push = (s = '') => md.push(s);

push('# HSE PC 前端 — 静态后端链路全量映射报告');
push('');
push('> 任务：HSE-PC-FRONTEND-COMPLETION-01（只读静态分析）。');
push('> 本报告及配套 JSON 仅基于源码静态扫描（正则 / 字符串读取），**未启动服务、未连接数据库、未发起任何真实网络请求**；“路由存在 / 代码存在”不等同于“真实交互通过”。');
push('');

// 基线
push('## 0. 基线与产物');
push('');
push(`- 仓库：${summary.baseline.repo}`);
push(`- 分支：${summary.baseline.branch}`);
push(`- HEAD：\`${summary.baseline.head}\``);
push(`- Tree：\`${summary.baseline.tree}\``);
push(`- Parent：\`${summary.baseline.parent}\``);
push(`- 基线 worktree：\`F:\\hse-production-acceleration-03\\worktrees\\go-live-acceleration-03\``);
push('');
push('### 0.1 总体统计');
push('');
push('| 指标 | 数值 |');
push('| --- | ---: |');
push(`| 前端端点定义（api/*.ts 解析） | ${summary.counts.frontendEndpointDefs} |`);
push(`| wired（匹配到后端路由） | ${summary.counts.wired} |`);
push(`| frontend_missing_route（断链） | ${summary.counts.broken} |`);
push(`| mock / 演示 / 占位 | ${summary.counts.mock} |`);
push(`| unknown（信息不足） | ${summary.counts.unknown} |`);
push(`| 后端路由（源码扫描枚举） | ${summary.counts.backendRoutesScanned} |`);
push(`| 后端路由文件扫描数 | ${summary.counts.backendFilesScanned} |`);
push(`| API_ONLY 后端端点合计 | ${summary.counts.apiOnlyTotal} |`);
push(`| — PC 候选（非排除大类、非 mock） | ${summary.counts.apiOnlyPcCandidate} |`);
push(`| — mock / 占位 | ${summary.counts.apiOnlyMock} |`);
push(`| — 排除大类（移动/微信/运维/WPS/IoT） | ${summary.counts.apiOnlyExcluded} |`);
push(`| 扫描到的 SQL 迁移文件 | ${summary.counts.sqlMigrationFilesScanned} |`);
push('');

// 方法学
push('## 0.2 方法学');
push('');
push('1. **前端端点**：从 `evidence/pc-inventory.json.frontendApis` 读取各 `api/*.ts` 中 `requestClient.get/post/put/delete/download` 定义的方法与 URL；模板变量 `${id}` 统一归一化为 `{}`。');
push('2. **后端路由**：独立脚本 `scan-backend.cjs` 只读解析 `server/app.js` 的挂载表（含变量 `require` 与内联 `require` 两种形式），递归展开聚合子路由 `router.use(\'/\', require(...))`，抽取 `router.METHOD(\'path\', …)` 的方法、路径、行号、`requireRole` 角色、handler 标识符、controller/service 依赖与 SQL 表名。');
push('3. **匹配**：前端 `baseURL=/api`（见 `安全看板vben/apps/web-naive/src/api/request.ts:146` 与 `vite.config.ts` 代理注释）；前端 URL 兼容带/不带 `/api` 前缀。`DOWNLOAD` 按 `GET` 匹配。先精确匹配方法+归一化路径，再做子路径前缀匹配。');
push('4. **表 / 迁移**：从路由文件及其引用的 controller/service 文本中正则抽取 `FROM/INTO/UPDATE/JOIN` 后的表名，再与 `server/sql`、`server/db`、`sql` 下 `CREATE TABLE` 的迁移文件反查。');
push('5. **权限线索**：`requireRole(...)` 参数在路由行内解析；全局 `authMiddleware` 见 `server/app.js:260`。');
push('');

// 局限
push('## 0.3 方法学局限（务必结合阅读）');
push('');
push('- **路由工厂**：部分 CRUD 由服务层工厂生成（如 `services/trainingShared.js:420/475/548/632` 的 `createTrainingSubRoute`，挂载于 `/api/training/{ledger,new-employees,driver,taihang}`），静态正则无法枚举；本报告已用源码证据补录该工厂端点，标注 `generation=service-factory`。');
push('- **表名为路由级而非端点级**：一张表可能在该路由文件的多个端点中出现，本报告把文件级表集合挂到每个端点上；端点具体读写了哪些表需结合 service/SQL 人工复核。');
push('- **噪声表名**：`age`、`position`、`v_employee_current`（视图）等列名/视图名可能被误判为表；迁移反查同理。');
push('- **数据范围（行级权限）**：乡镇 / 部门 / 网格行级过滤多在 service 或 scope-guard 中间件中实现，静态扫描只能给出“是否检出线索”，不能证明该端点已做严格行级隔离。');
push('- **事务 / 审计**：`BEGIN/COMMIT/ROLLBACK` 与审计表线索来自路由/service 文本正则；跨表写是否在单事务内、是否写审计版本表，需人工复核。');
push('- **API_ONLY 不等于未使用**：后端端点未匹配到前端 `api/*.ts` 的端点定义，可能是被组件直接调用、经通用封装调用，或前端 URL 动态拼接；“存在但无完整前端接入”需二次人工核对。');
push('- **匿名放行端点**：全局 authMiddleware 内置 PUBLIC_ROUTES 白名单（server/middleware/auth.js:103-116，含 login/refresh/logout/health 等），这些端点不要求有效 JWT；映射中 auth=public(匿名放行) 与全局 JWT 已做区分。');
push('- 本报告不评价生产可用性、不代表 E2E 通过。');
push('');

// 1. PC 模块覆盖
push('## 1. 覆盖的 PC 模块及 API 链摘要');
push('');

const modules = {};
for (const m of mapping) {
  if (!modules[m.module]) modules[m.module] = { rows: [], mounts: new Set(), ctl: new Set(), svc: new Set(), tables: new Set(), files: new Set() };
  const g = modules[m.module];
  g.rows.push(m);
  if (m.mount) g.mounts.add(m.mount);
  (m.controller || []).forEach((c) => g.ctl.add(c));
  (m.service || []).forEach((s) => g.svc.add(s));
  (m.tables || []).forEach((t) => g.tables.add(t));
  g.files.add(m.frontendFile);
}

const modOrder = Object.keys(modules).sort((a, b) => modules[b].rows.length - modules[a].rows.length);
push('| 模块 | 前端 API 文件 | 端点 | wired | 断链 | mock | 主要后端挂载 | 主要 Controller / Service | 主要 PG 表 |');
push('| --- | --- | ---: | ---: | ---: | --- | --- | --- | --- |');
for (const mod of modOrder) {
  const g = modules[mod];
  const w = g.rows.filter((r) => r.status === 'wired').length;
  const b = g.rows.filter((r) => r.status === 'frontend_missing_route').length;
  const k = g.rows.filter((r) => r.status === 'mock').length;
  const files = uniq([...g.files]).join('<br>');
  const mounts = [...g.mounts].join('<br>');
  const ctl = [...g.ctl].slice(0, 4).join('<br>');
  const svc = [...g.svc].slice(0, 4).join('<br>');
  const tables = [...g.tables].slice(0, 8).join(', ');
  push(`| ${mod} | ${files} | ${g.rows.length} | ${w} | ${b} | ${k} | ${mounts} | ${ctl || '—'}<br>${svc || '—'} | ${tables || '—'} |`);
}
push('');
push('> 注：`ExcludedPrototype` 为 mw/原型与 demo 前端；`Unknown` 为未被已注册 PC 路由经 `apiImports` 反查到的 API 文件（多为组件直接调用或通用封装），其端点仍按后端匹配结果给出状态。');
push('');

// 2. 断链
push('## 2. 断链清单（前端调用但后端无匹配路由）');
push('');
if (broken.length === 0) {
push('无。');
} else {
push('| 前端文件 | 方法 | URL | 模块 | 后端证据 | 说明 |');
push('| --- | --- | --- | --- | --- | --- |');
for (const b of broken) {
  const note = brokenNote(b);
  push(`| ${b.frontendFile} | ${b.method} | \`${b.url}\` | ${b.module} | ${b.routeFile || '—'} | ${note} |`);
}
}
push('');

function brokenNote(b) {
  if (b.url.includes('provider/status')) return '后端 `/api/hse/ai` 仅 risk-predict/classify/anomaly-detect/qa；Provider 健康状态已迁移至 `/api/hse/ai/v2/providers`、`/api/hse/ai/v2/health`（见 routes/ai-v2.js:21），旧 `/hse/ai/provider/status` 无对应路由。';
  if (b.url.includes('/file')) return '后端保单/其他险有具体文件路由 `/policies/:id/file`、`/other/:id/file`（routes/insurance/*.js）；前端使用泛化模板 `/${kind}/${id}/file`，未匹配到通用 `:kind` 文件下载端点。';
  return '静态扫描未在后端挂载表与路由中检出匹配方法+路径。';
}

// 3. API_ONLY
push('## 3. 后端存在但 PC 前端未接入的 API 大类（API_ONLY）');
push('');
push('### 3.1 按后端挂载分组（PC 候选，不含 mock/排除大类）');
push('');
const pcOnly = apiOnly.filter((a) => a.excludedCategory === 'pc-candidate' && !a.mock);
const byMount = {};
for (const a of pcOnly) (byMount[a.mount] = byMount[a.mount] || []).push(a);
const mountKeys = Object.keys(byMount).sort((x, y) => byMount[y].length - byMount[x].length);
push('| 后端挂载 | 未接入端点数 | 代表端点（方法 路径） |');
push('| --- | ---: | --- |');
for (const mk of mountKeys) {
  const rows = byMount[mk];
  const reps = rows.slice(0, 5).map((r) => `${r.method} ${r.fullPath.replace(/^\/api/, '')}`).join('<br>');
  push(`| \`${mk}\` | ${rows.length} | ${reps} |`);
}
push('');

push('### 3.2 排除大类（不计入 PC 接入缺口，单列备查）');
push('');
const excl = apiOnly.filter((a) => a.excludedCategory !== 'pc-candidate');
const byCat = {};
for (const a of excl) (byCat[a.excludedCategory] = byCat[a.excludedCategory] || []).push(a);
for (const cat of Object.keys(byCat).sort()) {
  push(`- **${cat}**：${byCat[cat].length} 个端点`);
}
push('');
push('### 3.3 mock / 占位 / 内存数据路由');
push('');
const mockOnly = apiOnly.filter((a) => a.mock);
push(`后端标注为 mock/占位的挂载共 ${mockOnly.length} 个端点（含 /api/demo-data、hse-notice、hse-hazard-baseline、hse-org-center 等）。前端侧另有 3 个 demo-data 端点（见第 1 节 ExcludedPrototype）。`);
push('');
push('另有 **内存降级态** 需单独留意：`services/trainingShared.js` 同时包含 PG 持久化与内存降级态（`memoryPlans / memoryRecords / memoryTrainingAttachments / memoryTrainingVersions` 等，见该文件头部注释）；PG 不可用时部分 CRUD 回退到进程内内存态，该部分不持久化。培训子实体（ledger/new-employees/driver/taihang）工厂链路的主数据落库情况需逐条核对。');
push('');

// 4. 权限 / 数据范围 / 事务 / 审计 缺口
push('## 4. 权限 / 数据范围 / 事务 / 审计 实现缺口');
push('');
const wired = mapping.filter((m) => m.status === 'wired');
const withRole = wired.filter((m) => m.permission.length > 0);
const jwtOnly = wired.filter((m) => m.permission.length === 0);
const scopeHit = wired.filter((m) => m.dataScope.detected);
const txHit = wired.filter((m) => m.txAuditNotes.transactionDetected);
const auditHit = wired.filter((m) => m.txAuditNotes.auditTables.length > 0);
push('| 维度 | 有线索端点数 | 占 wired | 说明 |');
push('| --- | ---: | ---: | --- |');
push(`| 显式 requireRole 角色约束 | ${withRole.length} | ${pct(withRole.length, wired.length)} | 其余 ${jwtOnly.length} 个端点仅依赖全局 JWT（app.js:260），未在路由行检出附加角色门禁。 |`);
push(`| 检出数据范围线索 | ${scopeHit.length} | ${pct(scopeHit.length, wired.length)} | 命中 scope-guard 中间件 / req.user 范围字段 / 范围列；行级隔离是否严密需 service 层复核。 |`);
push(`| 检出事务使用 | ${txHit.length} | ${pct(txHit.length, wired.length)} | 路由/service 文本检出 BEGIN；跨表写原子性与回滚需人工复核。 |`);
push(`| 命中审计/版本/历史表 | ${auditHit.length} | ${pct(auditHit.length, wired.length)} | 关联 audit/log/version/history 命名表；完整操作留痕需逐条核对。 |`);
push('');

push('### 4.1 主要角色门禁组合（wired）');
push('');
const roleGroup = {};
for (const m of withRole) {
  const k = m.permission.join('|');
  roleGroup[k] = (roleGroup[k] || 0) + 1;
}
push('| 允许角色 | 端点数 |');
push('| --- | ---: |');
for (const [k, v] of Object.entries(roleGroup).sort((a, b) => b[1] - a[1])) push(`| \`${k}\` | ${v} |`);
push('');

push('### 4.2 缺口关注点（静态线索，需人工复核）');
push('');
push('- **JWT-only 端点较多**：未检出附加 `requireRole` 的 wired 端点占比偏高；需确认其是否应限缩到特定角色，尤其是写操作与导出操作。');
push('- **行级数据范围**：部分列表/详情端点未检出范围过滤线索，存在跨乡镇/跨组织查看风险；需核对 service 中是否按 `req.user` 的组织/乡镇/网格做 WHERE 约束。');
push('- **事务一致性**：隐患/事故/三违等多表写入链路，需确认主表、版本表、关联表在同一事务内提交，失败可回滚。');
push('- **审计留痕**：考核扣分、状态流转、附件上传等写动作，需核对是否写入操作日志或版本表（如 `sys_operation_log`、`hazard_versions`、`accident_versions` 等）。');
push('- **越权拒绝**：模板参数 `/:id` 端点需确认存在资源归属校验，防止通过遍历 ID 访问他人数据。');
push('');

// 5. 产物
push('## 5. 产物路径与复算脚本');
push('');
push('| 文件 | 说明 |');
push('| --- | --- |');
push('| `F:\\HSE-PC-FRONTEND-COMPLETION-01\\working\\static-backend\\backend-mapping.json` | 主映射：每个前端端点一条记录（module/apiName/frontendFile/method/url/mount/routeFile/handler/controller/service/tables/migrations/auth/permission/dataScope/txAuditNotes/status），含 `broken`、`apiOnly`、`summary`。 |');
push('| `F:\\HSE-PC-FRONTEND-COMPLETION-01\\working\\static-backend\\backend-routes-scanned.json` | 源码扫描得到的后端全量路由清单（方法/挂载/文件/行号/角色/controller/service/表）。 |');
push('| `F:\\HSE-PC-FRONTEND-COMPLETION-01\\working\\static-backend\\scan-backend.cjs` | 后端路由只读扫描脚本。 |');
push('| `F:\\HSE-PC-FRONTEND-COMPLETION-01\\working\\static-backend\\build-mapping.cjs` | 前端↔后端匹配、表/迁移反查、缺口统计脚本。 |');
push('| `F:\\HSE-PC-FRONTEND-COMPLETION-01\\working\\static-backend\\generate-md.cjs` | 本报告生成脚本。 |');
push('');
push('复算：`node scan-backend.cjs` → `node build-mapping.cjs` → `node generate-md.cjs`（均为只读，不修改仓库、不连库）。');
push('');

function pct(n, d) { return d ? (100 * n / d).toFixed(1) + '%' : '—'; }

fs.writeFileSync(path.join(DIR, 'BACKEND-STATIC-MAPPING.md'), md.join('\n'), 'utf8');
console.log('MD written:', md.length, 'lines');
