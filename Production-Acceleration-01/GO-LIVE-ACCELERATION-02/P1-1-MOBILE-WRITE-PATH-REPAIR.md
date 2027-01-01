# P1-1 移动端隐患写路径修复报告（HSE-GO-LIVE-ACCELERATION-02）

- 工作线：移动端工作线 P1-1（移动端第二写路径修复）
- 候选工作树：`F:\hse-production-acceleration-02\worktrees\go-live-acceleration-02`
- 分支：`integration/hse-go-live-acceleration-02`
- 基线 HEAD：`b4422d8fef0c00e9e7fdf834f29614f6736ce2f3`（已用 `git rev-parse HEAD` 核验一致）
- 执行日期：2027-01-01（本机 Windows 11，Node v24.18.0，本机隔离 PG 17.10 @ 127.0.0.1:55437，trust 认证）
- 状态：**PASS_WITH_GAPS**（隐患写入口已 fail-closed 默认关闭；移动端建档/培训/巡查等链路尚未迁移到 PC 同一套服务，列为残留缺口，见第 6 节）

---

## 1. `/api/mobile/v1` 接口与挂载清单（实测代码梳理）

### 1.1 挂载链（`server/app.js`）

| 顺序 | 位置 | 说明 |
|---|---|---|
| 全局 | `app.js:260` `app.use('/api', authMiddleware)` | 所有 `/api` 请求先过 JWT 鉴权中间件（令牌有效、黑名单、`users.is_active`） |
| 挂载 | `app.js:467` `app.use('/api/mobile/v1', require('./routes/mobileV1'))` | 移动端统一聚合路由 |
| 守卫 | `server/routes/mobileV1.js:12` `router.use(mobileAuthGuard)` | 实时校验：`resolveAuthenticatedEmployee`（users.employee_id → employee.id，员工未软删）、账号锁定、微信绑定 active 一致、令牌 iat 不早于 bound_at；通过后写入 `req.actor` |
| 子路由 | `mobileV1.js:13-16` | `mobileV1Profile`（只读资料/菜单）、`mobileV1Legacy`（业务聚合）、`mobileV1Attachments`（附件上传/下载）、`mobileV1Activities`（活动批次） |

> 另有 `/api/mobile/auth`（`mobileAuth.js`，H5 手机号+密码登录）与 `/api/wechat-auth`（`wechatAuth.js`，OpenID 绑定）为登录/绑定入口，不属于隐患写路径，本次未改动。旧 H5 为独立前端，不在本仓库范围，未修改、未受影响。

### 1.2 隐患（public.hazards）写接口清单

| 路由 | 方法 | 服务函数（`mobileV1OpsService.js`） | 守卫 | 写入表 | P1-1 处置 |
|---|---|---|---|---|---|
| `/api/mobile/v1/hazard/submit` | POST | `submitHazard` | authMiddleware + mobileAuthGuard | `public.hazards`（discovered 建档） | **默认关闭** |
| `/api/mobile/v1/hazard/assign` | POST | `assignHazard` | authMiddleware + mobileAuthGuard | `public.hazards`（指派） | **默认关闭** |
| `/api/mobile/v1/hazard/rectify` | POST | `rectifyHazard` | authMiddleware + mobileAuthGuard | `public.hazards`（整改提交） | **默认关闭** |
| `/api/mobile/v1/hazard/review` | POST | `reviewHazard` | authMiddleware + mobileAuthGuard | `public.hazards`（复核/闭环） | **默认关闭** |

### 1.3 其他移动端写接口（非 hazards 主表，本次未纳入隐患状态机关闭范围）

| 路由 | 方法 | 服务函数 | 写入表 | 处置 |
|---|---|---|---|---|
| `/patrol/submit` | POST | `submitPatrol` | `grid_inspection_records` | 保留开放；P1-2 一并做幂等/竞态与跨用户加固（见 P1-2 报告） |
| `/patrol/attach` | POST | `attachPatrol` | `grid_inspection_records` | 保留开放（附件/照片补充） |
| `/assign` | POST | `createTask` | `mobile_dispatch_tasks`（+更新巡查记录状态） | 保留开放；P1-2 幂等/竞态加固 |
| `/assign/complete` | POST | `completeTask` | `mobile_dispatch_tasks`、`grid_inspection_records` | 保留开放 |
| `/training/submit` `/training/onboard/submit` `/training/review` | POST | `submitTraining` / `submitOnboard` / `reviewTraining` | `training_activity_records`（+ Outbox） | 保留开放；属培训域，不在本线隐患分叉范围，**未做 PC 服务对齐** |
| `/activities` `/activities/:id/void` | POST | `activityService` | 活动批次表（+ Outbox 事务） | 保留开放；独立活动域，未改动 |
| `/attachments` | POST | `attachmentService` | `biz_attachments`（staging 元数据） | 保留开放 |

只读接口（`/hazard/list`、`/hazard/detail`、`/hazard/todos`、`/hazard/assignable`、`/me`、`/menus`、巡查/培训列表与详情、附件 URL）不受关闭开关影响。

---

## 2. 识别出的分叉风险（修复前）

对照 PC 主链路 `server/services/hazardService.js`（唯一权威隐患状态机），移动端 `mobileV1OpsService.js` 此前复制了一套近似写逻辑，存在：

1. **复核直接闭环**：`reviewHazard` 通过后直接 `hazards.status = CLOSED`，缺少 PC 主链路独立 `close` 步骤（PC：`review` 置 `pending_review` + `review_result='pass'`，再由独立 `close` 校验后才闭环）。
2. **无履历/审计**：移动端写路径不写 `hazard_versions` 履历，不写 `sys_operation_log` 权威审计；PC 主链路在同一事务内写版本履历与审计（`writeHazardVersionInTx` / `writeAuditInTx`）。
3. **词表不一致**：移动端 `review_result` 写中文 `'通过' / '不通过'`，PC 规范词表为 `pass / fail`（`REVIEW_PASS='pass'`、`REVIEW_FAIL='fail'`）。
4. **无事务与行锁**：移动端写路径为单条 `UPDATE`，无 `BEGIN/COMMIT`、无 `SELECT ... FOR UPDATE` 行锁，并发下状态可被绕过校验。
5. **两套写路径并发**：PC 与移动端同时操作同一隐患时，状态、审计、履历可能分叉。

## 3. 方案选择

**选择：四个移动端隐患隐患写入口硬关闭（fail-closed），移除旧近似的移动端状态机实现，暂不把移动端接入 PC 服务。**

理由：PC `hazardService` 的状态流转耦合 `req` 上下文（`resolveScopeOrDeny` 组织数据范围、`resolveHazardActor` 身份、内存降级模式判定），其 `rectify/submitReview/review/close` 签名为 `(params, body, req)`，与移动端 `(db, actor, payload)` 契约不同；本线范围不修改 `hazardService.js`、`hazardScope.js`、`statisticsTrustService.js`、迁移与 SQL。在不复制第二套近似状态机的前提下，最稳妥的做法是先把移动端隐患写入口默认关闭，阻断第二写路径分叉；待后续迭代把移动端建档/指派/整改/复核统一收敛到 PC 同一服务与状态机后再放开。

> 未选择的方案：在移动端内部补事务/行锁/中文词表转换——这仍属“复制近似逻辑”，不能消除双写分叉，故不采用。

## 4. 代码位置与改动

改动文件：`server/services/mobileV1OpsService.js`（本线唯一改动的产品代码）。

| 位置 | 改动 |
|---|---|
| 服务文件顶部（`EMP_DEPT_JOIN` 之后） | 新增硬关闭常量与判定：`MOBILE_HAZARD_WRITE_DISABLED_CODE`、`denyMobileHazardWrite()`；**不提供任何环境变量放开开关**；主执行线终审收紧为硬关闭：`submitHazard(db, actor, payload)` 恒返回 403，`assignHazard/rectifyHazard/reviewHazard` 首行无条件拒绝；旧函数体仅作为函数内不可达死代码保留（不具可执行性）；另新增 `submitHazardForTest(db, actor, payload)`，仅 `NODE_ENV=test` 时临时置内部测试 bypass 后调用底层 `submitHazard`，路由层从不调用 |
| `submitHazard`（建档） | 入口先判断：非测试直调一律返回 403 `MOBILE_HAZARD_WRITE_DISABLED`，在任何 DB 查询前拒绝；保留 P1-2 幂等实现供后续迁移评审与测试验证 |
| `assignHazard`（指派） | 硬关闭：旧移动端指派逻辑已删除，无条件返回 403 拒绝，先于组织范围/DB 查询 |
| `rectifyHazard`（整改提交） | 硬关闭：旧移动端整改逻辑已删除，无条件返回 403 拒绝 |
| `reviewHazard`（复核） | 硬关闭：旧移动端复核逻辑已删除，无条件返回 403 拒绝；不再进入中文词表解析或直接置 CLOSED |

### 4.1 默认关闭的拒绝契约（稳定、可被客户端识别）

- HTTP 状态码：`403`
- 错误码字段：`code` / `errorCode` 均为 `MOBILE_HAZARD_WRITE_DISABLED`
- 信息：`移动端隐患指派/整改/复核写入口当前已硬关闭，请通过 PC 端办理隐患处置`
- 拒绝发生在任何状态写入之前（开关判断位于函数首行，先于 `getHazardActorCtx`、先于所有 `db.query`）
- 未删除、未放宽移动端鉴权与权限；未改动 `mobileAuth.js` / `mobileAuthGuard`

### 4.2 重新放开条件（硬关闭，无环境变量开关）

不存在运行期开关可重新放开上述四个写入口（主执行线终审已移除 `MOBILE_V1_HAZARD_WRITES_ENABLED` 开关语义）。后续若需恢复移动端写入，必须先完成移动端到 PC `hazardService` 状态机、事务/行锁、`hazard_versions`/`sys_operation_log` 审计、`review_result` 规范词表（pass/fail）的统一收敛，并以代码评审方式显式修改门禁；当前代码不保留可被环境变量重新放开的旧近似写逻辑。

## 5. 实测结果

测试库：`test_gl_accel02_ab`（本机隔离 PG 127.0.0.1:55437，独立唯一库；未使用/未清理其他任务库）。测试数据以 RUN_ID `GLA02-<pid>-<ts>` 隔离，按本套件创建的 id 精确清理。

### 5.1 单元测试（不连真实 DB，db stub）

命令：
```
pnpm exec jest __tests__/gl-accel02-mobile-write.gate.unit.test.js --config jest.config.js --runInBand --ci
```
（本机执行：`node node_modules\jest\bin\jest.js ...`，`NODE_ENV=test`）

结果：**退出码 0，1 套件，5 用例全部通过**（主执行线终审收紧后重跑）。
- 硬关闭：submit/assign/rectify/review 均在 DB 查询前返回 403 `MOBILE_HAZARD_WRITE_DISABLED`；
- 即使设置旧环境变量 `MOBILE_V1_HAZARD_WRITES_ENABLED=true` 也仍全部 403，无法重新放开；
- 非唯一冲突类 DB 错误经测试直调 `submitHazard` 时原样抛出，不被吞成幂等/假成功；
- 建档 INSERT 携带 `ON CONFLICT` 兜底（详见 P1-2 报告）。

日志：`F:\HSE-GO-LIVE-ACCELERATION-02\TEST-LOGS\p1-1-gate-unit.log`

### 5.2 真实 PG 集成测试（scoped，runInBand）

命令（环境变量见命令与报告附录）：
```
NODE_ENV=test ALLOW_INTEGRATION_TESTS=true \
  DB_NAME=test_gl_accel02_ab DB_DATABASE=test_gl_accel02_ab R03_TEST_PG_DBNAME=test_gl_accel02_ab \
  DB_HOST=127.0.0.1 R03_TEST_PG_HOST=127.0.0.1 DB_PORT=55437 R03_TEST_PG_PORT=55437 DB_USER=postgres \
  pnpm exec jest __tests__/gl-accel02-mobile-write.idempotency.integration.test.js \
  --config jest.integration.config.js --runInBand --ci
```

结果：**退出码 0，1 套件，7 用例全部通过**。P1-1 相关用例：
- 未登录访问四个隐患写入口 → 401，`hazards / hazard_versions / sys_operation_log` 计数零变化；
- 硬关闭下 submit/assign/rectify/review → 403，错误码 `MOBILE_HAZARD_WRITE_DISABLED`，三张表计数与内容零变化；
- 只读列表/详情/待办不受门禁影响，正常 200。

日志：`F:\HSE-GO-LIVE-ACCELERATION-02\TEST-LOGS\p1-2-idempotency-integration.log`

### 5.3 拒绝后数据库零变化断言

集成测试在拒绝请求前后分别统计 `hazards`、`hazard_versions`、`sys_operation_log` 行数，断言完全相等（before/after 对象相等）。测试结束后复核：`hazards=0`、`hazard_versions=0`、`sys_operation_log=0`、`users=0`、`employee=0`（本套件夹具已全部清理）。

## 6. 局限与 NOT_RUN

1. **残留缺口（NOT_RUN / 未对齐）**：移动端隐患建档（`submitHazard`）底层目前仍只写 `discovered`，不产生 `hazard_versions` 履历与 `sys_operation_log` 审计；该缺口已由集成用例显式记录在案。在硬关闭状态下，外部请求无法触达该建档路径；待迁移到 PC `create` 主链路后补齐。
2. **既有 Sprint-04 移动端全流程集成测试**（`server/__tests__/sprint04-mobile-v1.pg.integration.test.js`）原断言移动端 assign/rectify/review/submit 返回 200；硬关闭后该套件的隐患流程断言将与新门禁不一致。本线**未修改**该既有套件；是否更新断言或改由 PC 端覆盖，由主执行线在最终候选收口时统一判定。该套件本线 **NOT_RUN**。
3. 培训域写路径（`training_activity_records`）、巡查/任务域写路径未做 PC 状态机对齐；不在 P1-1 隐患分叉范围内。
4. 全量 Jest、TypeScript 检查、浏览器 E2E 由主执行线在最终候选上统一执行；本线仅运行 scoped Jest。
5. 未连接生产、未安装新依赖、未安装 Docker/WSL；未执行任何 `git add/commit/push/checkout/reset/restore`。

## 7. 本线改动文件清单

| 文件 | 类型 | 说明 |
|---|---|---|
| `server/services/mobileV1OpsService.js` | 修改 | 移除环境开关，四个隐患写入口硬关闭（fail-closed）；仅 `NODE_ENV=test` 的 `submitHazardForTest` 测试 helper 可触达底层幂等实现 |
| `server/__tests__/gl-accel02-mobile-write.gate.unit.test.js` | 新增 | 门禁硬关闭 / 旧环境变量不可重新放开 / DB 错误不吞噬 / ON CONFLICT 单元测试（5 用例） |
| `server/__tests__/gl-accel02-mobile-write.idempotency.integration.test.js` | 新增 | 真实 PG 门禁拒绝、零变化、幂等与跨用户隔离集成测试（P1-1 + P1-2 共用） |

未改动：`hazardService.js`、`hazardScope.js`、`statisticsTrustService.js`、`server/db/migrations/`、`server/sql/`、`deploy/`、`sql/auth_schema.sql`、健康检查/启动入口。
