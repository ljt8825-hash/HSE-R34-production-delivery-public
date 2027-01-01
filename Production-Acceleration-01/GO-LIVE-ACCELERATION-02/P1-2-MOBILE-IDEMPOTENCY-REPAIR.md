# P1-2 移动端上报幂等竞态修复报告（HSE-GO-LIVE-ACCELERATION-02）

- 工作线：移动端工作线 P1-2（移动端上报幂等竞态修复）
- 候选工作树：`F:\hse-production-acceleration-02\worktrees\go-live-acceleration-02`
- 分支：`integration/hse-go-live-acceleration-02`
- 基线 HEAD：`b4422d8fef0c00e9e7fdf834f29614f6736ce2f3`
- 执行日期：2027-01-01，本机隔离 PG 17.10 @ 127.0.0.1:55437（trust），测试库 `test_gl_accel02_ab`
- 状态：**PASS**（隐患/巡查/任务三条上报写入路径的 SELECT-then-INSERT 竞态已用数据库唯一约束 + ON CONFLICT 修复；跨用户幂等键隔离已补齐；真实 DB 并发与重试用例通过）

---

## 1. 竞态根因

修复前 `submitHazard`（`mobileV1OpsService.js` 原 547-576 行）以及 `submitPatrol`、`createTask` 采用相同的 **SELECT-then-INSERT** 模式：

1. 先 `SELECT ... WHERE client_request_id = ?` 判断是否已存在；
2. 不存在再 `INSERT`。

并发/弱网重试下存在两类问题：

- **重复建档（竞态）**：两个请求（或弱网重试）同时通过 SELECT，均未查到记录，随后都执行 INSERT；后到的 INSERT 命中数据库唯一约束抛出 `23505 unique_violation`，被路由层当成 500 内部错误，而不是幂等返回同一条记录。
- **跨用户泄露**：SELECT 仅按 `client_request_id` 匹配，不带操作人条件；用户 B 复用用户 A 的幂等键时，会读到/返回 A 的业务记录，造成越权读取。

底层依赖的唯一约束（已在正式 schema 中存在，本次不新建索引、不改迁移/SQL）：

| 表 | 唯一索引 | 定义 |
|---|---|---|
| `public.hazards` | `ux_hazards_client_request_id` | UNIQUE `(client_request_id) WHERE client_request_id IS NOT NULL`（部分索引） |
| `public.grid_inspection_records` | `ux_gir_client_request_id` | UNIQUE `(client_request_id) WHERE client_request_id IS NOT NULL` |
| `public.mobile_dispatch_tasks` | `ux_mobile_dispatch_client_request_id` | UNIQUE `(client_request_id) WHERE client_request_id IS NOT NULL` |
| `public.training_activity_records` | `training_activity_records_client_request_id_key` | UNIQUE `(client_request_id)`（全列，见第 5 节局限） |

## 2. 实现方式（真实 DB 唯一约束，非假实现）

统一采用 **唯一约束兜底 + ON CONFLICT DO NOTHING + 归属复核** 模式，三条写入路径一致：

1. **归属内预查**：`SELECT ... WHERE client_request_id = ? AND <owner 列> = ?`，命中本人记录 → 幂等返回同一条。
2. **跨用户冲突探测**：再按 `client_request_id` 全表查归属；若记录存在但归属他人 → 返回 `409 CLIENT_REQUEST_ID_CONFLICT`，不返回他人记录；若归属本人但已软删 → `400 CLIENT_REQUEST_ID_UNAVAILABLE`。
3. **INSERT ON CONFLICT**：`INSERT ... ON CONFLICT (client_request_id) WHERE client_request_id IS NOT NULL DO NOTHING RETURNING ...`。部分索引的冲突目标谓词与索引定义严格一致。
4. **冲突后复核**：INSERT 未返回行（说明被唯一约束拦截）时，先按归属内重查；命中本人 → 幂等返回；命中他人 → 409；都不存在（已删除占用）→ 400。
5. **错误不被吞噬**：ON CONFLICT 只兜底明确的幂等唯一冲突；连接中断、其他唯一约束、非幂等 DB 错误一律向上抛出，由路由层转 500，不被吞成幂等成功或假成功。

### 2.1 各路径归属列与代码位置

| 路径 | 服务函数 | 归属列 | 代码位置（`mobileV1OpsService.js`） |
|---|---|---|---|
| 隐患建档 | `submitHazard` | `submitter_user_id` | 归属预查/冲突探测/ON CONFLICT/冲突后复核 |
| 巡查上报 | `submitPatrol` | `submitter_user_id` | 归属预查/冲突探测/ON CONFLICT/冲突后复核 |
| 任务派发 | `createTask` | `assigner_employee_id` | 归属预查/冲突探测/ON CONFLICT/冲突后复核 |

### 2.2 幂等返回契约

- 同键 + 同操作人重试：`ok:true`，`data.idempotent=true`，返回与首次相同的 `record_id` / `task_id`，数据库不产生第二条记录。
- 同键 + 不同操作人：`ok:false`，`status=409`，`code=CLIENT_REQUEST_ID_CONFLICT`，不泄露他人业务字段。
- 已软删记录占用编号：`ok:false`，`status=400`，`code=CLIENT_REQUEST_ID_UNAVAILABLE`。

## 3. 与 P1-1 门禁的关系

隐患写入口硬关闭（P1-1），路由层不暴露绕过；底层幂等修复在服务函数内完成。为在关闭状态下仍能对真实 DB 验证并发正确性，仅提供 `submitHazardForTest(db, actor, payload)` 测试 helper（仅 `NODE_ENV=test` 时临时置内部测试 bypass 后调用底层 `submitHazard`）；路由层 `mobileV1Legacy.js` 从不调用该 helper，外部请求无法绕过门禁。`submitPatrol`、`createTask` 不在隐患门禁范围内，其幂等加固直接生效。

## 4. 实测结果

### 4.1 单元测试（mock DB，不连库）

文件：`server/__tests__/gl-accel02-mobile-write.gate.unit.test.js`
命令：
```
node node_modules\jest\bin\jest.js __tests__/gl-accel02-mobile-write.gate.unit.test.js --config jest.config.js --runInBand --ci
```
- 退出码：**0**；用例 **5 通过 / 5 总计**（主执行线终审收紧后重跑，见 `TEST-LOGS\final-p1-2-idempotency.log` 对应同一套件）。
- 断言：硬关闭下四个写入口均 403 `MOBILE_HAZARD_WRITE_DISABLED` 且零 DB 查询、旧环境变量 `MOBILE_V1_HAZARD_WRITES_ENABLED=true` 不能重新放开；建档 INSERT SQL 包含 `ON CONFLICT (client_request_id) WHERE client_request_id IS NOT NULL DO NOTHING`；非唯一冲突类 DB 错误（如连接重置）经测试 helper 原样抛出，不被吞噬。

日志：`F:\HSE-GO-LIVE-ACCELERATION-02\TEST-LOGS\p1-1-gate-unit.log`

### 4.2 真实 PG 集成测试（scoped，runInBand，隔离库 test_gl_accel02_ab）

文件：`server/__tests__/gl-accel02-mobile-write.idempotency.integration.test.js`
环境变量：
```
NODE_ENV=test ALLOW_INTEGRATION_TESTS=true
DB_NAME=DB_DATABASE=R03_TEST_PG_DBNAME=test_gl_accel02_ab
DB_HOST=R03_TEST_PG_HOST=127.0.0.1 DB_PORT=R03_TEST_PG_PORT=55437 DB_USER=postgres
DB_PASSWORD=local-trust-nonempty-placeholder
JWT_SECRET / JWT_REFRESH_SECRET=<本线测试占位值>
```
命令：
```
node node_modules\jest\bin\jest.js __tests__/gl-accel02-mobile-write.idempotency.integration.test.js --config jest.integration.config.js --runInBand --ci
```
- 退出码：**0**；用例 **7 通过 / 7 总计**。

P1-2 相关实测用例：

| 用例 | 结果 | 实测断言 |
|---|---|---|
| 同 `clientRequestId` 重试 | 通过 | 首次 `idempotent=false`，重试 `idempotent=true`，同一 `record_id`；`hazards` 按该 cid 计数 = 1 |
| 跨用户复用他人编号 | 通过 | B 用 A 的 cid → `409 CLIENT_REQUEST_ID_CONFLICT`； hazards 计数不变；B 经 `getHazardDetail` 读不到 A 的隐患（403/404） |
| 并发同键竞态（8 并发） | 通过 | 8 个 Promise 全部成功，返回记录 id 集合大小 = 1；该 cid 在 `hazards` 计数 = 1 |
| 建档状态与审计缺口记录 | 通过 | 新建档 `status='discovered'`；`hazard_versions`、`sys_operation_log` 计数不增（残留缺口，见 P1-1 报告第 6 节） |

日志：`F:\HSE-GO-LIVE-ACCELERATION-02\TEST-LOGS\p1-2-idempotency-integration.log`

### 4.3 数据库事后复核

测试结束后在 `test_gl_accel02_ab` 复核：`hazards=0`、`hazard_versions=0`、`sys_operation_log=0`、`users=0`、`employee=0`；本套件夹具已按 id 精确清理，未做全局 `MAX(id)` 或全局清理。

## 5. 局限与 NOT_RUN

1. **培训上报未做 ON CONFLICT 加固**：`submitTraining` / `submitOnboard` 在事务内逐条 SELECT-then-INSERT，其唯一索引为全列 `training_activity_records_client_request_id_key`；本线未改动培训域代码。并发同键理论上仍可能命中 23505，列为后续项。**NOT_RUN**（培训并发用例）。
2. 弱网重试场景由“同键重试返回同记录”与“8 并发仅落一条”用例间接覆盖；未做真实网络抖动/超时注入测试。
3. `createTask` 的幂等键为可选；未传 `client_request_id` 时不启用 ON CONFLICT 兜底（与 PC `create` 一致：未传幂等键保持原 INSERT 路径）。
4. 隐患建档仍不写履历/审计（P1-1 残留缺口）；本线只修复幂等与竞态，不补齐 PC 状态机/审计。
5. 全量 Jest、TS 检查、浏览器 E2E 由主执行线在最终候选上统一执行；本线未运行全量套件。
6. 未连接生产、未安装新依赖、未触碰其他任务数据库与共享库。

## 6. 本线改动文件清单

| 文件 | 类型 | 说明 |
|---|---|---|
| `server/services/mobileV1OpsService.js` | 修改 | `submitHazard` / `submitPatrol` / `createTask` 归属隔离 + ON CONFLICT 幂等竞态修复 |
| `server/__tests__/gl-accel02-mobile-write.gate.unit.test.js` | 新增 | ON CONFLICT 语句与 DB 错误不吞噬单元测试 |
| `server/__tests__/gl-accel02-mobile-write.idempotency.integration.test.js` | 新增 | 真实 PG 重试/跨用户/并发集成测试 |

未改动：`hazardService.js`、`hazardScope.js`、`statisticsTrustService.js`、`server/db/migrations/`、`server/sql/`、`deploy/`、`sql/auth_schema.sql`、健康检查/启动入口；未执行任何 git 写操作。
