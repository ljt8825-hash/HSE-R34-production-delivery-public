# HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 任务B：`/api/demo-data` 生产权限安全加固 — 结果回执

## 结论

**PASS_WITH_GAPS**

- 本次任务范围内：演示数据接口的生产 fail-closed 禁用与非生产最小角色授权已落地，新增安全矩阵单元测试 **24/24 通过**，未引入新的回归失败。
- 遗留 GAP（与本次改动无关，基线既有）：全量单元测试仍有 **13 个失败用例**，分布在 `personnel-insurance.unit.test.js` 与 `import-personnel-behavior.unit.test.js`；经基线复跑比对，失败清单与数量在改动前完全一致（见“回归比对”），不属于本次任务范围。

## 1. 提交绑定信息

| 项 | 值 |
|---|---|
| 分支 | `fix/ac-01-b-demo-data` |
| 基线 HEAD（任务书指定） | `a622f43a5c79b543365ce56ffa913827f7ab2fd4` |
| 最终 commit SHA | `10c24646a7a65bd16717c076edca7f13f456ca9b` |
| commit Tree | `2f15d005f55c0f49b7e4eaf438678f0d283b32c1` |
| commit Parent | `a622f43a5c79b543365ce56ffa913827f7ab2fd4`（= 基线，未偏离主线） |
| 是否 push | 否（仅本地 commit，未推送远端） |
| 工作区 | 提交后 `git status` 干净；未修改 `server/app.js`、未改 main/PR、未连生产、未触碰其他 worktree 与 `G:\hse-dashboard` |

提交包含 3 个文件（`git show --stat HEAD`）：

- `server/routes/demo-data.js`（守卫实现，+34 行）
- `server/__tests__/demo-data-security.unit.test.js`（新增安全矩阵测试，+223 行）
- `server/db/audit/t3-schema-compat-audit.json`（T3 静态审计快照按既有生成器重新生成，仅行号偏移与扫描文件数变化，SQL 出现次数 3639 不变）

## 2. 路由 / 写入口全清单（加固前枚举）

挂载点：`server/app.js:585` `app.use('/api/demo-data', demoDataRoutes)`（本次未修改 `app.js`）。

| 方法 | 路径 | 性质 | 实际 SQL 影响表 |
|---|---|---|---|
| GET | `/api/demo-data/status` | 读 | `system_settings`（读 `demo_data_active` 标志）；逐模块 `SELECT COUNT(*) ... WHERE is_deleted=false AND is_demo=true` |
| POST | `/api/demo-data/generate` | 写 | 事务内 `INSERT` 演示记录到：`training_records`、`violation_records`、`hazards`、`accidents`、`regulations`、`emergency_plans`、`vehicles`、`over_age_personnel`、`hse_warning_record`；读 `employee` 花名册取姓名/身份证；`CREATE TABLE IF NOT EXISTS system_settings`、逐模块 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS is_demo`；`upsert system_settings.demo_data_active=true` |
| POST | `/api/demo-data/clear` | 写 | 事务内逐模块 `UPDATE <table> SET is_deleted=true WHERE is_demo=true AND is_deleted=false`（覆盖 MODULES 全部 10 个 key，含已禁用的 `personnel_insurance`）；`upsert system_settings.demo_data_active=false`；统计 `SELECT COUNT(*)` |

模块清单（`MODULES`）：`training_records`、`violation_records`、`hazards`、`accidents`、`regulations`、`emergency_plans`、`vehicles`、`personnel_insurance`（`disabled: true`，生成显式返回“不支持”，不 INSERT）、`over_age_personnel`、`hse_warning_record`。

未发现 `PUT/DELETE/PATCH` 等其他写入口；源码结构测试断言写路由恰为 2 个（generate/clear）。

## 3. 加固前现状（审计结论）

- **全局认证**：`server/app.js:260` `app.use('/api', authMiddleware)` 对受保护路径强制 JWT，匿名请求返回 401。
- **路由级授权**：`/api/demo-data` 挂载点（`app.js:585`）**未挂任何 `requireRole` 或权限码守卫**；通过全局认证后，**任意角色**（含 `hse_manager`、`production`、`viewer` 等）均可调用 `generate` / `clear` / `status`。
- **生产开关 / 环境判断**：路由内**没有任何 `NODE_ENV` 生产判断**，也没有环境变量或配置形式的生产禁用开关。
- **前端隐藏**：前端 `安全看板vben/.../system/demo-data/index.vue` 有演示数据管理页面，但后端接口可被直接构造请求访问；**仅靠前端入口隐藏，后端不构成授权边界**。
- 结论：存在“已登录非授权角色可向多张业务表批量写入/软删演示数据”的越权写缺口。

## 4. 修复实现（路由层，fail-closed，可独立测试）

实现位置：`server/routes/demo-data.js`

| 守卫 | 位置 | 行为 |
|---|---|---|
| 生产 fail-closed 守卫 | `server/routes/demo-data.js:27-36`（注册于路由最前端，先于一切业务逻辑） | `process.env.NODE_ENV === 'production'` 时直接 `403` 应答全部方法与路径；不进入业务逻辑、不连接业务库、不读取 `req.headers` / `req.query` / `req.body` 作为放行依据，不提供任何请求头/查询参数/环境变量旁路 |
| 非生产最小角色门禁 | `server/routes/demo-data.js:23`（角色集合）、`:39`（`router.use(requireRole(...DEMO_MANAGE_ROLES))`） | 非生产环境仅 `system_admin` / `admin` 可进入演示数据管理；未登录由全局 `authMiddleware` 拒绝（401），其余角色由本守卫拒绝（403） |

要点：

- 守卫全部收敛在路由层，**未改动 `server/app.js`**，不影响其他并行任务。
- 生产环境下：未登录（全局 401）、普通用户、`hse_manager`、`admin`、`system_admin` 等**任何角色**一律不得生成/清理/写业务数据。
- 非生产环境：未登录 401；`hse_manager`、`production`、`viewer`、`group_admin`、`township_manager`、`manager` 等非授权角色 403，且不获取数据库连接、不执行任何写 SQL。
- 未降低或删除既有断言；`personnel-insurance` 既有对 demo-data 挂载/禁用的断言保持通过。

## 5. 权限矩阵（加固前 → 加固后）

| 环境 | 身份 / 角色 | 加固前 | 加固后 |
|---|---|---|---|
| production | 未登录 | 401（全局认证） | 401（全局认证），不触达演示业务逻辑 |
| production | 任意已登录角色（`system_admin`/`admin`/`hse_manager`/`production`/`viewer`/…） | 可访问（越权） | **403 拒绝**，不连业务库、零写操作 |
| test / 非生产 | 未登录 | 401 | 401，零写操作 |
| test / 非生产 | `hse_manager` | 可访问（越权写） | **403**，零写操作 |
| test / 非生产 | `production` / `viewer` / `group_admin` / `township_manager` / `manager` | 可访问（越权写） | **403**，零写操作 |
| test / 非生产 | `system_admin` / `admin` | 可访问 | 可通过门禁（授权范围内） |

## 6. 测试与回归

### 6.1 新增安全矩阵测试

- 文件：`server/__tests__/demo-data-security.unit.test.js`（纯本地 mock `../config/db`，不连接真实 PG，不写业务表）
- 覆盖：
  - production：`status`/`generate`/`clear` 对 6 类角色全部 403；匿名请求 401/403；请求头（`X-Demo-Data-Allow`、`X-Internal-Admin`、`X-Forwarded-For`）与查询参数（`demo/bypass/internal`）不构成旁路；被拒请求不 fall-through 到 404 兜底；被拒请求 `pool.connect` 未调用、无 `INSERT/UPDATE/DELETE/ALTER/CREATE/DROP/TRUNCATE` 写 SQL。
  - 非生产：未登录 401；6 类非授权角色 403 且零写入；`system_admin`/`admin` 通过门禁。
  - 源码结构：生产判定依据 `NODE_ENV=production`；授权集合仅 `system_admin`/`admin`；生产守卫不读 `req.headers/query/body`；写入口仍为 generate/clear。

命令与结果：

```
cd server
$env:NODE_ENV='test'; npx jest --runInBand --runTestsByPath __tests__/demo-data-security.unit.test.js
```

- 退出码：**0**
- 结果：**Test Suites 1 passed, 1 total；Tests 24 passed, 24 total**
- 日志：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\b\logs\demo-data-security-final.log`（过程日志：`demo-data-security-new.log`）

### 6.2 全量单元回归

命令：

```
cd server
$env:NODE_ENV='test'; npx jest --runInBand
```

| 指标 | 基线（改动前，stash 路由改动 + 移出新测试） | 最终（本分支提交后） |
|---|---|---|
| Test Suites | 2 failed, 175 passed, 177 total | 2 failed, 176 passed, 178 total |
| Tests | 13 failed, 2920 passed, 2933 total | 13 failed, **2944 passed**, 2957 total |

- 新增 24 个用例全部通过；失败用例数量与清单与基线**完全一致**，未引入新失败。
- 失败套件：`__tests__/personnel-insurance.unit.test.js`、`__tests__/import-personnel-behavior.unit.test.js`（人员保险冲突校验 / 批量续保 FOR UPDATE / 查重异常 fail-closed 等，属既有业务逻辑用例，与演示数据权限加固无关）。
- 日志：
  - 最终全量：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\b\logs\full-unit-final.log`
  - 基线全量：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\b\logs\full-unit-baseline.log`
  - 人员保险既有套件复跑：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\b\logs\personnel-insurance-regression.log`（基线比对：`personnel-insurance-baseline.log`）
  - T3/WPS 审计快照复跑：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\b\logs\audit-suites-recheck.log`

### 6.3 边界遵守

- 测试仅使用本地 mock / 隔离内存，**未连接生产数据库**，未修改任何生产业务表结构。
- 未杀本地 PostgreSQL 集群（55437/55438/55440）。
- 未执行 `git push`，未修改 main、PR、远端仓库。

## 7. 遗留风险与未完成事项

1. **既有回归失败（GAP，非本次引入）**：全量单元 13 个失败用例为基线既有，归属人员保险 / 导入闭环业务逻辑，需对应业务任务另行修复；本次未改动相关代码。
2. **前端演示页面**：后端已在非生产收敛到 `system_admin`/`admin`、生产彻底禁用；前端 `system/demo-data` 页面入口未在本次任务中移除（任务边界为后端权限加固）。生产部署后该页面即使被访问，后端接口亦返回 403，不构成数据风险；后续可由前端任务评估是否隐藏/下线该菜单。
3. **T3 审计快照**：因路由文件行号偏移 + 新增测试文件被扫描，已用既有 `server/scripts/audit-t3-schema-compat.cjs --out` 重新生成；SQL 出现次数 3639 未变，快照无时间戳（确定性测试已通过）。
4. 未运行集成/E2E 与真实 PG 用例（本任务限定本地 mock 单元测试，`ALLOW_INTEGRATION_TESTS` 未启用）。

## 8. 证据索引

- 守卫实现：`server/routes/demo-data.js:23,27-36,39`
- 安全测试：`server/__tests__/demo-data-security.unit.test.js`
- 审计快照：`server/db/audit/t3-schema-compat-audit.json`
- 基线/最终全量日志：见 6.2
