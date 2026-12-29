# HSE-Sprint-10-FIX03 最终报告

- 生成日期：2026-12-29
- 候选分支：`integration/hse-sprint10-fix03`
- 基线（FIX02）：`df821d396156e460ea20ac9ecc1107665945c193`（Tree `dbdf366de9869454a828e84269a7e65d86a2b701`）
- 最终 HEAD：`813c6c34fb8f8b81dc85fa0d8d1e23e52c73a3ba`
- 最终 Tree：`3846a8927304dfa4e052b7f88a8aa9f647e3e97f`
- 最终 Parent：`8c225ced6070721af4ca475f1758e254a3e12003`
- 最终状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`
- 生产准入判定：`PASS_WITH_GAPS`（开发侧可关闭项已关闭；双底座权威 Schema、DBA 生产盘点/备份恢复、运维生产只读盘点等外部材料仍为 `EXTERNAL_APPROVAL_REQUIRED`，不构成生产部署批准，保持生产写操作禁令）

## 一、执行摘要

本轮在独立 worktree `E:\hse-sprint10-fix03` 与独立分支 `integration/hse-sprint10-fix03` 上基于 FIX02 候选完成 5 个提交，未修改 main、未修改或合并 PR #7、未部署生产、未连接生产数据库执行写操作、未修改生产配置或服务、未覆盖 D 盘原始微信小程序。

开发侧结果：

- BLK-12 关闭：`hse_manager` 直接访问 `/#/system/users`、刷新、动态路由加载均被路由守卫拦截并进入 `/#/403`；不渲染“新增用户”等管理按钮；后端 `GET /api/core/users` 仍返回 403，未通过放宽 API 权限解决。admin 用户/角色管理不受影响。
- 事故报告人必填校验修复：统一 `reporterId` 为主契约字段，`reporter` 为兼容文本字段；前端选择报告人后提交，空报告人阻止提交；后端 `createAccidentSchema` 在显式携带 `reporter`/`reporterId` 时校验必填，保留历史省略字段的兼容调用。
- 事故调查流程修复并实测：开始调查、填写调查信息、详情读取、刷新持久化；隔离 PG 中 `accidents.status='调查中'`、`accident_investigations` 新增记录、`sys_operation_log` 有“创建事故记录/更新事故/新增调查记录”审计记录。
- 事故页 EmployeeSelector 未导入修复；同时发现并修复 EmployeeSelector 既有缺陷：后端选择器返回 camelCase 字段与组件 snake_case 契约不一致、`dropdownRender` 覆盖默认选项导致下拉无选项、`Spin` 包裹选项和 ID 字符串类型导致校验失败；修复后真实浏览器可选报告人。
- BLK-13 根因查明：`/api/overview/cards` 依赖 `public.hse_dashboard_card_config`，隔离库未迁移该表。当前候选对 PostgreSQL `42P01` 降级返回 HTTP 200、`code:0`、空分组、`degraded:true`、`code:'SCHEMA_OBJECT_MISSING'`、`missingObjects:['public.hse_dashboard_card_config']`，不再 500。该表权威归属仍需双底座/DBA 确认，未自行创建权威表结构。
- BLK-14 关闭：新增 `scripts/build-vben-candidate.ps1` 干净构建流程，`git archive` 导出源码，使用仓库 `deploy/vben-env/{base,development,production,analyze}.env` 受控注入，frozen lockfile 离线安装并构建生产模式；校验 `_app.config.js` 与 `index.html` 静态资源路径；不提交秘密值。
- 浏览器测试：主 E2E 25 项 PASS；真实服务不可用（停止候选 Express，真实静态代理 502）与恢复重试 PASS；真实接口超时（隔离 PG 表锁阻塞 `/api/hazards` 查询，浏览器 10 秒超时并显示“请求超时，请稍后再试”，释放后恢复）PASS；401/403 权限四层验证 PASS（500/503 中的 503 未在候选 Express 中产生，实际为代理 502，见后文说明）。
- 全量 Jest：见“六、测试结果”；首次全量 2 个审计快照测试因新增单测文件导致扫描计数 1101 失败，已通过重建 T3 静态审计 JSON 修复并最终重跑全量。
- 外部责任方材料仍未收到；逐项形成交付状态矩阵与到人/到材料/验收条件清单（见 `EXTERNAL-DELIVERY-STATUS-MATRIX.md`）。

## 二、最终 Git 身份

- 分支：`integration/hse-sprint10-fix03`
- HEAD：`813c6c34fb8f8b81dc85fa0d8d1e23e52c73a3ba`
- Tree：`3846a8927304dfa4e052b7f88a8aa9f647e3e97f`
- Parent：`8c225ced6070721af4ca475f1758e254a3e12003`
- 完整历史保留：包含 FIX02 `df821d396156e460ea20ac9ecc1107665945c193` 及其全部祖先；未重写、未重新初始化。
- Bundle：`F:\hse-sprint10\delivery\HSE-FIX03-CANDIDATE.bundle`
  - 字节数：`119,877,852`
  - SHA256：`1263264350e149738eac9e47e13c2e53893fb22c08ff4b6c60997ed0b58fe2d1`
  - `git bundle verify`：`is okay`，`records a complete history`，ref `refs/heads/integration/hse-sprint10-fix03` 指向 `813c6c34...`
  - GitHub 单文件 100MB 限制：bundle 约 114MiB，不放入公开仓库/证据 ZIP，随本对话附件及本报告登记交付；公开仓库 ZIP 不含 bundle。

## 三、提交列表

1. `5faec39cb3a9f91a8438e61cce8f16437148090b`：路由守卫/403/用户按钮、事故报告人/调查 UI/API、后端事故 schema、overview 卡片降级、构建脚本与环境模板、报告人单测。
2. `a3eea1c85b762e47f5afb615e4412435b836df28`：修正构建产物资源路径断言为 `/jse/` 与 `/css/`，`_app.config.js` 断言 `"VITE_GLOB_API_URL":"/api"`。
3. `6abfab52f054326063397ac224edc0633ad8c392`：事故页导入 `EmployeeSelector`；安全总览父/子路由 `authority` 增加 `hse_manager`，修复 manager 登录落 403。
4. `8c225ced6070721af4ca475f1758e254a3e12003`：`EmployeeSelector.vue` 归一化 camelCase/snake_case、移除覆盖默认选项的 `dropdownRender`、移除包裹选项的 `Spin`、`employee_id` 转数值并修复变更事件项查找。
5. `813c6c34fb8f8b81dc85fa0d8d1e23e52c73a3ba`：新增单测使 T3 静态审计 `scannedJsFiles` 由 1100 变为 1101，重生成 `server/db/audit/t3-schema-compat-audit.json`（仅该 1 行计数变化，未修改其他审计证据文件）。

## 四、变更范围

基线到 HEAD 共 16 个文件变更，`+400 / -44`。详见 `patches/fix03-diffstat.txt` 与 `patches/fix02-to-fix03-full.diff`。

| 文件 | 目的 |
|---|---|
| `安全看板vben/apps/web-antd/src/router/guard.ts` | 新增 `hasRouteAuthority`，每次导航按当前用户角色校验 `to.meta.authority`，无权限跳 `/403` |
| `.../router/routes/core.ts` | 新增 `/403` 核心路由 |
| `.../router/routes/modules/hse-01-overview.ts` | 安全总览/首页 authority 允许 `hse_manager`，保证 manager 登录首页可达 |
| `.../views/system/users/index.vue` | 新增用户按钮仅 admin 渲染 |
| `.../views/accidents/index.vue` | 报告人 `reporterId` 表单校验、调查信息 Modal/记录表/API 调用、EmployeeSelector 导入 |
| `.../api/hse/accidents.ts` | 事故调查记录接口类型与 GET/POST 方法 |
| `.../components/hse/EmployeeSelector.vue` | 字段归一化、选项渲染修复、ID 数值化、变更项查找修复 |
| `server/schemas/accidents.js` | 显式 reporter/reporterId 必填校验；更新 schema 兼容 |
| `server/routes/overview.js` | `42P01` 缺表降级空配置 200，返回缺失对象 |
| `server/db/audit/t3-schema-compat-audit.json` | T3 静态审计扫描计数 1100→1101 |
| `server/__tests__/fix03-accident-reporter-schema.unit.test.js` | 报告人契约 5 条单测 |
| `scripts/build-vben-candidate.ps1` | 干净 clone 构建脚本 |
| `deploy/vben-env/*.env` | 受控非秘密 Vben 环境模板 |

## 五、WP-A 缺陷关闭说明

### 5.1 BLK-12 权限

- 代码：`guard.ts` 在 `isAccessChecked` 后按 `userStore.userInfo.roles` 检查 `to.meta.authority`；不匹配时 `return { path: '/403', query: { from: to.fullPath } }`；`core.ts` 注册 `FallbackForbidden`。
- `system/users` 的“新增用户”按钮增加 `v-if="isAdmin"`（`roles.includes('admin')`）。
- 安全总览 `HseOverview`、`HseCockpit` authority 为 `['admin','hse_manager']`，避免 manager 默认首页被误拦。
- 验证：admin 访问用户页显示“新增用户”并能列出用户；manager 登录落 `/#/overview/cockpit`；manager 直接访问 `/#/system/users` 与刷新后均为 `/#/403?from=%252Fsystem%252Fusers`；manager `GET /api/core/users` 403；无 token `GET /api/hazards` 401。
- 未放宽后端 API 权限。

### 5.2 事故报告人字段契约

- 前端表单字段 `reporterId`，`EmployeeSelector` 绑定 `accidentForm.reporterId`，`@change` 回填 `accidentForm.reporter` 姓名。
- 前端 `formRules.reporterId` validator：数值 ID>0 或 `reporter` 非空；`handleSave` 兜底 warning。
- 后端 `createAccidentSchema`：基于 `createAccidentBaseSchema.superRefine`，仅当 payload 显式包含 `reporter` 或 `reporterId` 键时，要求 `reporterId` 正整数或 `reporter` 非空文本，否则抛“报告人不能为空”；`updateAccidentSchema` 使用 base.partial() 保留更新兼容；历史完全不传报告人字段的旧测试/调用继续兼容。
- 验证：5 条单测 PASS；真实 API 携带 `reporter:"" reporterId:null` 返回 HTTP 400；浏览器空报告人提交弹窗保持打开并显示“请输入报告人”；选择 “Sprint10 Admin” 后提交成功，事故总数 8→9，数据库 `accidents.reporter_id=1`。

### 5.3 事故调查流程

- UI：详情抽屉“填写调查信息”按钮与 Modal（调查负责人/调查日期/调查过程/调查发现/调查结论），抽屉内“调查记录”表格。
- API：`GET/POST /api/accidents/:id/investigations`。
- E2E：事故创建成功 → 详情存在“开始调查/填写调查信息” → 开始调查状态变“调查中” → 提交调查记录 → 抽屉可见“FIX03调查员/2026-.../作业人员未按规定设置警示/一般责任事故...” → 刷新后重新查看仍存在。
- 数据库实测：`accidents.id=9, description='FIX03-E2E事故-1798548578027', status='调查中', reporter_id=1`；`accident_investigations.id=2, accident_id=9, investigator='FIX03调查员', findings='作业人员未按规定设置警示', conclusion='一般责任事故，完善现场警示', is_deleted=false`；`sys_operation_log` id 140 `accidents/create` “事故#9 新增调查记录#2”、id 139 “更新事故 ID=9”、id 138 “创建事故记录”。

### 5.4 BLK-13 `/api/overview/cards` 500

- 根因：`server/routes/overview.js` 查询 `hse_dashboard_card_config`；隔离库 `public.hse_dashboard_card_config` 不存在（`to_regclass` NULL），PostgreSQL 报 `42P01`，旧代码返回 500。
- 现有代码证据：`hse_dashboard_card_config` 在 `server/routes/hse-dynamic-capability.js` 的 `ensureTables()` 中有 `CREATE TABLE IF NOT EXISTS` 定义，仅挂在 dynamic-capability 路由中，隔离库未执行初始化。
- 处理：候选 overview 路由捕获 `42P01` 返回 HTTP 200 降级空配置；未自行建表、未改权威 Schema。
- 实测：`GET /api/overview/cards`（admin）HTTP 200，`code=0`，`degraded=true`，`code='SCHEMA_OBJECT_MISSING'`，`missingObjects=['public.hse_dashboard_card_config']`，`list=[]`。
- 未关闭的权威项：该表是否纳入权威迁移、由双底座提供方给出 DDL/迁移账本/概览卡片依赖视图定义；当前阻断状态保留为外部材料缺口。

## 六、测试结果

### 6.1 全量 Jest

- 最终全量命令：`cd E:\hse-sprint10-fix03\server && set NODE_ENV=test && npx jest --runInBand`
- 首次全量日志 `evidence/jest-full-fix03.log`：2 suites failed / 165 passed / 167 total；3 tests failed / 2778 passed / 2781 total（失败为 T3 静态审计 `scannedJsFiles` 1100 vs 1101，由新增单测文件触发）；原始失败日志保留。
- 重生成 `server/db/audit/t3-schema-compat-audit.json` 后最终全量日志 `evidence/jest-full-fix03-final.log`：`Test Suites: 167 passed, 167 total`；`Tests: 2781 passed, 2781 total`；`Time: 169.954 s`；全部通过，退出码 0。
- 受影响专项：报告人 schema 单测 5/5 PASS；事故业务闭环/调查/修复单测 19/19 PASS（早期已执行）。

### 6.2 浏览器 E2E（真实 Chrome + Playwright + 候选 Express + 隔离 PG）

完整结果见 `PC-BROWSER-E2E-REPORT.md` 与 `evidence/browser-e2e-result.json`：

- admin 登录/退出、菜单、用户与角色列表、新增用户按钮：PASS。
- hse_manager 登录、菜单差异、直接 URL/刷新拦截 `/403`、后端 403/401：PASS。
- 隐患登记 → 整改 → 反馈 → 提交复查 → 复查通过 → 关闭 → 刷新持久化：PASS。
- 事故空报告人阻止、选择报告人创建、详情、开始调查、调查提交/读取/刷新持久化：PASS。
- 三违登记/列表/刷新持久化：PASS。
- 构建脚本干净构建：`evidence/build-final` 日志与 `build-result.json` 见 `BUILD-REPRODUCTION.md`。
- 故障测试：真实停止 Express 后静态代理 502 + 前端 toast 错误、登录态保留、恢复后页面重载数据恢复 PASS（`evidence/browser-fault-e2e-result.json`）；真实 PG 表锁导致接口超时约 10 秒显示“请求超时”，释放锁后恢复 PASS（`evidence/browser-timeout-e2e-result.json`）。

## 七、未完成/外部阻断

详见 `PRODUCTION-BLOCKER-REGISTER.md` 与 `EXTERNAL-DELIVERY-STATUS-MATRIX.md`。核心外部阻断：

1. 双底座：权威 DDL、Schema 指纹、迁移账本、employee 组织关系定义、考核事件日志、三张事故辅助表、Outbox/Worker、附件契约、事务边界/幂等/错误码、概览卡片表/视图定义均未收到。
2. DBA：生产 PG 只读盘点、权威 DDL 差异、备份策略/真实备份校验、隔离恢复演练、迁移失败恢复、应用回滚顺序、RPO/RTO 未提供。
3. 运维：生产 Node/PG/Git 版本、运行目录/代码版本、Nginx/HTTPS/systemd/PM2、配置变量名称与缺失清单（无秘密值）、日志监控磁盘备份、H5/飞书旧写入路径及关闭方案未提供。
4. 业务负责人：事故模块首批开放、报告人强制规则、三违模块范围、非首批入口关闭确认未签署。
5. 503 状态未实际产生：候选静态代理对上游连接拒绝返回 HTTP 502（如实记录，不伪造 503）；超时通过真实 PG 表锁验证。
6. 事故报告人后端采用“显式字段时必填、省略兼容历史”折中，需业务确认是否对全部新接口强制。

## 八、安全与边界声明

- 未修改 main；未更新或合并 PR #7。
- 未部署生产；未执行生产迁移；未修改生产数据、配置、服务、Nginx、systemd、飞书权限。
- 未覆盖 D 盘原始微信小程序。
- 所有写操作、表锁超时测试均在隔离库 `127.0.0.1:55432/test_hse_fix01_e2e` 进行；仅新增隔离测试夹具组织关系用于让 EmployeeSelector 有可选项（`FIX03测试项目部`，employee 1/2），不属于生产 Schema。
- 未提交秘密值：Vben 环境模板仅含非秘密 `VITE_*` 配置；测试凭据只存在于隔离环境与 E2E 脚本/日志中，公开前应视为测试专用隔离值。