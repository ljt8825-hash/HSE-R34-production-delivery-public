# 任务 C：隐患双台账与审核身份收口 — RESULT

## 0. 交付元信息

| 项 | 值 |
|---|---|
| 任务 | HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 任务 C（含后续补充 commit） |
| 工作目录（独立 worktree） | `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\worktrees\wt-c` |
| 分支 | `fix/ac-01-c-hazard-authority` |
| 基线 HEAD（任务指定） | `a622f43a5c79b543365ce56ffa913827f7ab2fd4` |
| 基线核验 | `git rev-parse HEAD` 在改动前等于上述基线，工作区干净 |
| 首个收口 commit | `e3626b761d3afd6818b87a86463397a846d36653`（Tree `786ce88b841ecdcb4c37868da96f6bb7ad7549b1`，Parent=基线） |
| 补充收口 commit HEAD | `14ade97f6f323e8f4f2fcd55072ab39cf750ee4e` |
| 补充 commit Tree | `035923bf13624eb8aafae66ba8c419159b964f7f` |
| 补充 commit Parent | `e3626b761d3afd6818b87a86463397a846d36653`（首个收口 commit，线性叠加，无越界提交） |
| 是否绑定最终 HEAD | 是（报告中所有文件、命令、证据均对应补充 HEAD `14ade97f`） |
| 远端动作 | 未 push、未改 main/PR、未连生产、未动其他 worktree 与 `G:\hse-dashboard` |
| 执行环境 | Windows 11，Node 22.23.2，本机 PostgreSQL 55437（trust，回环） |
| 隔离测试库 | `test_ac01_c_01`（55437，本轮新建/清理于本任务；未触碰既有 `test_gl_accel*` / `test_bif*`） |

> 说明：本轮仅收口隐患域，未扩大到事故、三违、培训、新网格巡检写入。

## 1. 台账读写关系图（Mermaid）

```mermaid
flowchart LR
  subgraph PC["PC /api/hazards（权威台账 hazards）"]
    A[上报 create] --> B[整改 rectify]
    B --> C[提交复查 submit-review]
    C --> D[复查 review]
    D --> E[关闭 close]
  end

  Hazards[("public.hazards\n唯一权威隐患台账")]
  Hazards ---|读: list/stats/detail/versions/attachments/analysis| PC

  subgraph Legacy["旧台账 hazard_record 系列（本轮收口为只读）"]
    LR[("hazard_record")]
    RT[("rectification_task")]
    RA[("rectification_action")]
    RR[("review_record")]
  end

  Rect["/api/hse/hazard-rectification/*\n旧整改闭环模块"]
  Insp["/api/hse/employee/inspection-center/hazard-records/*"]
  Risk["/api/risk-control/:id/generate-hazard\n风险→隐患联动（GAP-1 收口）"]

  Rect -. 写入口已 410 关闭 .-> RT
  Rect -. 写入口已 410 关闭 .-> RA
  Rect -. 写入口已 410 关闭 .-> RR
  Insp -. 写入口已 410 关闭 .-> LR
  Risk -. 路由守卫 410 关闭，服务层兜底 .-> Hazards

  Bridge["formal-hazard 桥接\nhazardService.create"]
  Insp -- 受控桥接(读 hazard_record → 写 hazards) --> Bridge
  Bridge --> Hazards

  InspRead["hazard-records 列表/详情/统计/追溯"] -. 只读保留 .-> LR
  RectRead["rectification 列表/详情/统计/AI 建议"] -. 只读保留 .-> RT
```

- 唯一权威隐患台账：`public.hazards`，状态机在 `services/hazardService.js`。
- 旧台账四张表 `hazard_record / rectification_task / rectification_action / review_record` 本轮起**只读**，历史数据保留、不删除、不迁移。
- 检查记录 → 正式隐患的受控桥接 `formal-hazard` 保留，内部经 `hazardService.create` 落 `hazards`，不双写。
- 风险点 → 隐患自动生成联动（`risk-control generate-hazard`）本轮已收口，不再直写 `hazards`。

## 2. 全部写入口清单与处置

### 2.1 权威台账 `hazards`（保留，走统一状态机 + 权限码 + 认证身份）

| 业务动作 | 端点 | 权限码 | Service 入口 | 处置 |
|---|---|---|---|---|
| 上报建档 | `POST /api/hazards/` | `hse:hazard:create` | `hazardService.create` | 保留；必须以 `discovered` 创建，拒绝夹带状态/复查字段 |
| 普通编辑 | `PUT /api/hazards/:id` | `hse:hazard:update` | `hazardService.update` | 保留；拒绝状态/复查/整改专属字段，仅 discovered/processing 可编辑 |
| 删除 | `DELETE /api/hazards/:id` | `hse:hazard:delete` | `hazardService.remove` | 保留；仅 discovered 可删 |
| 整改提交 | `PUT /api/hazards/:id/rectify` | `hse:hazard:update` | `hazardService.rectify` | 保留；操作人取 `req.user` |
| 提交复查 | `PUT /api/hazards/:id/submit-review` | `hse:hazard:update` | `hazardService.submitReview` | 保留；操作人取 `req.user` |
| 复查 | `PUT /api/hazards/:id/review` | `hse:hazard:review` | `hazardService.review` | 保留；复查人取 `req.user`，拒绝请求体冒用他人 ID |
| 关闭 | `PUT /api/hazards/:id/close` | `hse:hazard:close` | `hazardService.close` | 保留；关闭操作人取 `req.user`，必须 pending_review + 复查合格 |
| 附件上传/删除 | `POST/DELETE /api/hazards/:id/attachments...` | create / delete | `uploadAttachment/deleteAttachment` | 保留 |

身份来源（`hazardService.js`）：
- `review`：`actor = resolveHazardActor(req)`，无认证身份 fail-closed；请求体 `reviewerId` 与登录态不一致即拒绝；落库 `reviewer_id = actor.id`。
- `close`：`actor = resolveHazardActor(req)`，无认证身份 fail-closed；落库操作人取自 actor。
- 未见由请求体 `userId/operatorId/reviewerId` 决定复查人或关闭人的旁路。

### 2.2 旧整改闭环模块 `/api/hse/hazard-rectification/*`（本轮关闭写入口）

代码：`server/routes/hse-hazard-rectification/main.js`；守卫：`server/services/legacyHazardWriteClosure.js`。

| 端点 | 处置 | 响应 |
|---|---|---|
| `POST /confirm` | 关闭（410） | 410 `LEGACY_HAZARD_WRITE_DISABLED`，不触达 controller/service、不查库 |
| `POST /tasks` | 关闭（410） | 同上 |
| `PUT /tasks/:id` | 关闭（410） | 同上 |
| `DELETE /tasks/:id` | 关闭（410） | 同上 |
| `POST /tasks/:taskId/actions` | 关闭（410） | 同上 |
| `PUT /actions/:id` | 关闭（410） | 同上 |
| `DELETE /actions/:id` | 关闭（410） | 同上 |
| `POST /reviews` | 关闭（410） | 同上（旧 body `reviewer_id` 不再生效） |
| `DELETE /reviews/:id` | 关闭（410） | 同上 |
| `GET /tasks`、`GET /tasks/:id`、`GET /tasks/:taskId/actions`、`GET /reviews`、`GET /reviews/:id`、`GET /stats`、`GET /stats/overdue`、`GET /responsible/:employeeId/tasks` | 只读保留 | 200 |
| `POST /tasks/:id/ai-suggestions` | 保留（无业务表写入的辅助建议） | 200 |

### 2.3 检查中心 hazard_record `/api/hse/employee/inspection-center/hazard-records/*`（本轮关闭状态流转写入口）

代码：`server/routes/hse-employee/inspection-center.js`。

| 端点 | 处置 | 响应 |
|---|---|---|
| `POST /hazard-records`（自由建档） | 关闭（410） | 410，不触达 controller/service、不查库 |
| `PUT /hazard-records/:id`（通用改状态） | 关闭（410） | 同上 |
| `PUT /hazard-records/:id/assign` | 关闭（410） | 同上 |
| `PUT /hazard-records/:id/complete`（整改提交） | 关闭（410） | 同上（不再由旧台账独立推进闭环） |
| `PUT /hazard-records/:id/review` | 关闭（410） | 同上（旧 body 复查人不再生效） |
| `PUT /hazard-records/:id/close` | 关闭（410） | 同上（不再独立关闭隐患） |
| `DELETE /hazard-records/:id` | 关闭（410） | 同上 |
| `PUT /hazard-records/:id/confirm` | 关闭（410） | 同上 |
| `GET /hazard-records`、`/stats`、`/open`、`/overdue`、`/task/:taskId`、`/responsible/:employeeId`、`/:id`、`/source/:sourceType/:sourceId` | 只读保留 | 200 |
| `POST /hazard-records/from-inspection` | 受控暂存入口保留 | 200；旧台账暂存记录，正式隐患由 formal-hazard 桥接同步到 hazards |
| `GET/POST /hazard-records/:id/formal-hazard` | 受控桥接保留 | 200；内部 `inspectionHazardBridgeService` → `hazardService.create`，幂等、不重复建档 |

### 2.4 其他直写 `hazards` / 旧表的旁路（本轮核查与处置）

| 位置 | 直写表 | 本轮处置 |
|---|---|---|
| `POST /api/risk-control/:id/generate-hazard`（`riskControlService.generateHazard`，原 `services/riskControlService.js:1308`） | `hazards`（INSERT，旧中文状态 `未完成`，绕过 hazardService 状态机；并写 `risk_hazard_links`、`risk_sources.hazard_count`、版本记录） | **已收口（GAP-1）**：路由层在 `requireRole` 之后、controller/service 之前绑定 `legacyHazardWriteClosedMiddleware` 返回 410；服务层 fail-closed 兜底直接返回确定性 410 描述符，不连 pool、不产生半成品/旧状态数据。取舍说明见第 5 节 |
| `routes/demo-data.js:271`（`generateHazards` seed） | `hazards`（种子/演示数据，`is_demo=true`） | 未改代码，列为残余 GAP：演示/种子数据，生产应按既有部署门禁隔离；非业务闭环写入口 |
| `services/inspectionCenterService.js`（`createInspectionRecord` 自动登记 hazard_record） | `hazard_record`（受控桥接暂存） | 保留为检查记录→暂存来源；不推进 hazards 权威闭环 |
| 移动端隐患写入口 | （前轮已硬关闭） | 本轮未扩大复核，沿用前轮结论，列为 NOT_RUN 复核项 |

## 3. 修改文件清单（相对基线，含补充 commit）

### 3.1 首个收口 commit `e3626b76`
| 文件 | 类型 | 说明 |
|---|---|---|
| `server/services/legacyHazardWriteClosure.js` | 新增 | 旧台账写入口统一关闭守卫：410 + `LEGACY_HAZARD_WRITE_DISABLED`，fail-closed，不触达 DB |
| `server/routes/hse-hazard-rectification/main.js` | 修改 | 9 个旧写入口改绑关闭守卫；只读入口与 AI 建议保留 |
| `server/routes/hse-employee/inspection-center.js` | 修改 | 8 个 hazard_record 状态流转写入口改绑关闭守卫；只读、from-inspection、formal-hazard 保留 |
| `server/__tests__/ac01-c-legacy-write-closure.unit.test.js` | 新增 | 收口 410、零业务层/DB 触达、只读可达、复查/关闭身份 fail-closed 与冒用拒绝、静态结构核验 |
| `server/__tests__/ac01-c-legacy-write-closure.integration.test.js` | 新增 | 真实本地 PG（55437 / `test_ac01_c_01`），收口写入口 410 + 业务表行数前后快照一致 |
| `server/__tests__/inspection-production-boundary.unit.test.js` | 修改 | 旧台账收口入口边界断言由“403”对齐为“410 收口”，保留无写副作用断言（非削弱） |
| `server/db/audit/t3-schema-compat-audit.json` | 修改 | 仅 `scannedJsFiles` 计数 1138→1141；`totalOccurrences=3639`、SQL 表/列引用零漂移（脚本再生成比对一致） |

### 3.2 补充 commit `14ade97f`
| 文件 | 类型 | 说明 |
|---|---|---|
| `server/routes/risk-control/main.js` | 修改 | `POST /:id/generate-hazard` 在 `requireRole('admin','hse_manager')` 之后绑定收口守卫；保留鉴权先行，未授权仍 401/403 |
| `server/services/riskControlService.js` | 修改 | `generateHazard` 移除直写 hazards 的 INSERT/事务/降级内存分支；改为 fail-closed 返回 410 描述符（`LEGACY_HAZARD_WRITE_DISABLED`），不触达 pool；`linkRiskHazard` 保留为内部辅助（不再被调用） |
| `server/routes/risk-control/main.write-auth.unit.test.js` | 修改 | generate-hazard 从“进入业务层”通用断言移出；新增专用用例：admin/hse_manager 410 且 controller 未调用，viewer/未登录/无角色仍 403/401 且不触达；静态结构断言守卫已绑定 |
| `server/__tests__/ac01-c-legacy-write-closure.unit.test.js` | 修改 | 新增 GAP-1 服务层用例：直接调用 service 返回 410 描述符、不触达 pool、不带旧中文状态；body 操作人字段不生效、不产生 payload |
| `server/__tests__/ac01-c-legacy-write-closure.integration.test.js` | 修改 | 集成装配挂载 risk-control 路由；generate-hazard 纳入 ALL_WRITES 快照断言（410 + 业务表零变化） |
| `安全看板vben/apps/web-naive/src/views/inspection/tasks/detail.vue` | 修改 | 移除旧 hazard_record 的“提交整改/复核/关闭”按钮、弹窗与对应 handler/状态；操作列改为只读提示并引导至 `/hazards`；保留录入检查记录、from-inspection 关联、formal-hazard 同步桥接 |

未修改：`server/app.js`、权威服务 `hazardService.js` 的写入路径、main/PR、生产配置、其他 worktree。t3 审计 JSON 在补充 commit 再生成后与 committed 版本字节一致（core 引用零漂移）。

## 4. 测试命令、退出码与结果

### 4.1 补充专项单测（收口 + risk-control 鉴权）
- 命令：`npx jest __tests__/ac01-c-legacy-write-closure.unit.test.js routes/risk-control/main.write-auth.unit.test.js --silent`
- 退出码：`0`
- 结果：2 套件，**38 通过 / 0 失败**
- 日志：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\c\logs\unit-c-supplement.log`

### 4.2 补充真实本地 PG 集成测试
- 环境：`ALLOW_INTEGRATION_TESTS=true NODE_ENV=test DB_HOST=127.0.0.1 DB_PORT=55437 DB_USER=postgres DB_NAME=test_ac01_c_01`
- 命令：`npx jest --config jest.integration.config.js __tests__/ac01-c-legacy-write-closure.integration.test.js --silent`
- 退出码：`0`
- 结果：1 套件，**20 通过 / 0 失败**；门控通过；含新增 generate-hazard 用例，五张业务表（hazards + 4 旧表）调用前后行数快照一致
- 日志：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\c\logs\integration-ac01-c-supplement.log`

### 4.3 隐患域定向回归（单测）
- 命令：`npx jest fix09-hazard-safe-closure hazard-ac-integration-contract hazard-create-idempotency hazard-edit-delete-boundary hazard-state-guard hazardOrgAttribution w2-hazard-single-path w4-inspection-hazard-bridge inspectionHazardClosure03 inspectionCenterService hazardTransitionAudit specialHazardStatus hazardResolvedMapping w2-b-employee-resolver risk-control --silent`
- 退出码：`0`
- 结果：16 套件，**219 通过 / 0 失败**
- 日志：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\c\logs\unit-hazard-targeted-supplement.log`

### 4.4 前端 vitest（web-naive 隐患/路由契约）
- 命令（vben 根目录）：`npx vitest run --dom apps/web-naive/src/views/hazards apps/web-naive/src/router`
- 结果：7 套件 **68 通过**；`edit-delete-boundary.spec.ts` 依赖 `process.cwd()=web-naive`，在 web-naive 目录单独运行 **9 通过**（根目录运行的 ENOENT 为 cwd 假设差异，非代码回归，见 `logs/vitest-edit-delete-cwd.log`）。
- 日志：`logs\vitest-hazards-supplement.log`、`logs\vitest-edit-delete-cwd.log`。
- 说明：web-naive 未配置独立前端单测脚本/`vue-tsc`，未执行全量类型检查（NOT_RUN）。

### 4.5 全量单测回归
- 命令：`npx jest --silent`
- 退出码：`1`（存在 2 个基线既有失败套件，见下）
- 结果：178 套件，2961 例，**2948 通过 / 13 失败**
- 日志：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\c\logs\unit-full-supplement.log`

**基线对照**：失败套件为 `import-personnel-behavior.unit.test.js`、`personnel-insurance.unit.test.js`（人事/保险域 `duplicate_active_policy` 相关，与隐患域无关），与基线 `unit-baseline-4.log` 一致；本轮改动后仍为同一 2 套件、13 失败，**未新增任何单测失败**。

### 4.6 覆盖的任务要求
| 任务要求 | 覆盖证据 |
|---|---|
| 唯一权威台账 hazards | 2.1 清单；权威闭环由 fix09/hazard-ac-contract 等既有单测通过（4.3） |
| 旧写入口被拒绝且业务表零变化 | 4.1 收口 410 + 零 controller/DB 触达；4.2 真实 PG 行数前后快照一致 |
| 复查/关闭人来自认证身份而非请求体 | 4.1 身份 fail-closed、冒用 reviewerId 拒绝；权威服务代码 `resolveHazardActor` |
| 越权/跨组织/重复关闭/非法状态跳转 | 既有 fix09、hazard-state-guard、hazard-edit-delete-boundary 套件通过（4.3）；本轮未放宽其守卫 |
| risk-control generate-hazard 不再直写 hazards | 4.1 服务层 410 + 零 pool 触达；4.2 集成快照零变化；路由守卫静态核验 |
| 原有 PC 完整闭环仍通过 | 4.3 隐患域定向回归 219 通过；4.4 前端隐患/路由契约通过 |
| 未跳过/削弱既有测试 | 仅对齐旧收口入口 403→410 契约与 generate-hazard 新契约；其余既有测试未改 |

## 5. 遗留风险 / GAP

1. **[GAP-1 已收口]** risk-control `generate-hazard` 旁路写 hazards：已在路由 + 服务层 fail-closed（410），不再直写 hazards、不产生非法旧状态、未授权/失败请求业务表零变化。
   - 取舍说明：未改走 `hazardService.create`。原因：风险↔隐患关联、风险计数、版本记录与隐患创建不在同一事务内，跨服务复用 create 无法保证失败无半成品（需要共享事务或带补偿的 saga）；而该联动不属 PC 首发隐患闭环。后续若恢复联动，必须在同一事务/补偿链路内经 `hazardService.create` 建档，并统一身份与组织范围。
2. **[GAP-残留]** demo-data 种子直写 hazards：演示/种子工具按旧状态词表建档（`is_demo=true`）；生产部署须按既有门禁隔离，不得作为生产数据来源。
3. **[GAP-3 部分收口]** PC 检查中心旧 hazard-records 动作接口：
   - web-naive 首发看板：`inspection/tasks/detail.vue` 的旧整改/复核/关闭按钮与弹窗已移除，动作列只读并引导至 `/hazards`；`from-inspection` 暂存与 `formal-hazard` 桥接保留。
   - 路由/菜单证据：`hse-inspection.ts` 中 `/inspection/tasks/detail/:id` 为 `hideInMenu: true`，由“检查任务”列表进入；父级“检查管理”为独立 B 线菜单，非隐患治理闭环主导航。隐患闭环主导航为 `/hazards`（`hse-hazards.ts`，`views/hazards/index.vue`，走 `/api/hazards`，已由 ac-integration-contract 契约核验不受影响）。
   - web-antd：`apps/web-antd/src/views/risk-control/index.vue` 仍有“由风险生成隐患”按钮调用已收口的 `/risk-control/:id/generate-hazard`，后端已 410 阻止写入；web-antd 非本轮首发看板，按钮前端收口列为范围外遗留，不在本 worktree 修改。
4. **[NOT_RUN]** 空隔离库上的权威闭环真实 PG 端到端：`test_ac01_c_01` 为最小空库，缺 bootstrap 核心表（users/employee/组织等），未在其上跑通 create→…→close 全链路；该链路由既有 mock 单测覆盖，真实 PG 端到端须在已种子化测试库或 bootstrap 补齐后复核。
5. **[NOT_RUN]** 移动端隐患写入口：前轮已硬关闭，本轮未在新基线重跑移动端相关集成/E2E。
6. **[NOT_RUN]** web-naive 全量类型检查（vue-tsc）未执行；本轮前端改动为按钮/弹窗/只读提示的最小移除，未引入新的类型依赖。
7. **[基线既有]** 人事/保险域 2 套件 13 例失败：与隐患收口无关，基线即失败，本轮未处理，交由对应模块任务闭环。

## 6. 结论

**PASS_WITH_GAPS**

- 隐患双台账收口在后端代码层落地：旧 `hazard_record` 系列写入口与 risk-control 风险→隐患联动旁路全部 410 fail-closed、零业务表写入；权威台账 hazards 唯一承载隐患闭环；复查/关闭身份绑定 `req.user`，拒绝请求体冒用。
- 补充单测 38 例、真实 PG 集成 20 例、隐患域定向回归 219 例通过；前端隐患/路由契约通过；全量单测失败数与基线持平，无新增失败。
- 未达 FULL PASS 的原因：第 5 节残留 GAP（demo-data 种子、web-antd 按钮收口）与 NOT_RUN 项（空库端到端、移动端复核、全量类型检查）不在本轮收口范围内，需后续任务闭环。本结论仅针对任务 C 收口，**不等于生产 READY**。
