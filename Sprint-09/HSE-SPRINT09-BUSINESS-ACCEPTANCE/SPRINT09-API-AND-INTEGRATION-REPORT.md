# SPRINT09-API-AND-INTEGRATION-REPORT

## 1. 隔离运行环境

- 数据库：`127.0.0.1:55432 / test_hse_sprint09`（合成库，测试后已删除）。
- 服务：原生 Node.js 启动 `server/app.js`，`PORT=15809`、`NODE_ENV=development`、`DB_NAME=test_hse_sprint09`。
- 配置保护：全部使用本轮合成占位值和临时 JWT；无真实生产秘密。
- 合成账号：仅存在于临时库的 `hse_manager` 测试账号，测试后随库删除。

## 2. Sprint-08 异常专项复核结果

| 接口 | 本轮实测 | 根因（服务端脱敏日志 + SQL） | 归属 | 处理 |
|---|---|---|---|---|
| `POST /api/hazards` | HTTP 200，`code=-1`，`column "checker_id" of relation "hazards" does not exist` | 隔离库 `hazards` 为旧版本 Schema，缺业务列 | 双底座/权威 Schema 与迁移基线缺失 | 列外部依赖清单，未手工补表 |
| `GET /api/accidents` | 503 `SCHEMA_NOT_READY`，缺 `accident_attachments, accident_versions` | 事故闭环表未在仓库现有迁移中完整创建 | Schema 依赖 | 列外部依赖 |
| `POST/GET /api/accidents` 写门禁 | 代码存在 `requireSchema` 门禁 | 缺表即 503，不产生部分写入 | 主体代码门禁符合预期 | 保留 |
| `GET /api/mobile/v1/todos` | 503 `IDENTITY_LOOKUP_FAILED` | 日志：`SELECT id, employee_id FROM public.users ...` → `column "employee_id" does not exist` | Schema：`users` 缺 `employee_id` | 列外部依赖 |
| `GET /api/core/roles` | 500 `获取角色列表失败` | 日志：`SELECT COUNT(*) ... FROM roles WHERE is_deleted = false` → `column "is_deleted" does not exist` | Schema：`roles` 定义与代码查询不一致（仓库迁移无该列） | 列外部依赖；未单方面引入补列 |
| `GET /api/core/users` | 403 | 路由显式 `adminOnly`，`hse_manager` 被拒绝 | 预期权限控制 | 无需修复；下轮补 admin/组织范围矩阵 |
| `GET /api/violations` | HTTP 200，`code=-1` | 日志：缺 `hse_assessment_rule` 表；路由 catch 返回 200 业务失败 | Schema 缺失 + 返回状态码契约不理想 | 列外部依赖；登记 HTTP 状态语义整改建议 |
| `GET /api/hazards` | 200 `code=0` | 基础表存在 | PASS（读） | — |
| `GET /api/personnel` | 200 `code=0` | 基础表存在 | PASS（读） | — |

## 3. 统一后端架构核对

- 路由挂载集中：`server/app.js` 挂载 `/api/training`、`/api/violations`、`/api/accidents`、`/api/hazards`、`/api/mobile/v1`、`/api/core/users`、`/api/core/roles` 等。
- 事故路由采用 `routes/accidents/main.js` → controller → `accidentService.js`，写入口结构门禁 fail-closed，未执行 DDL。
- `sys_operation_log` 审计写入因旧 Schema 缺列失败（日志可见）；属于 Schema 不一致，未关闭或弱化审计。
- 未发现本轮需要大改的认证/JWT 体系；未引入新依赖；未修改 Vben 核心。
- 遗留架构问题：`/api/violations` 等业务失败仍以 HTTP 200 返回 `code=-1`，客户端需按业务 envelope 判定；列入上线后契约统一清单。

## 4. 双数据底座接口边界

- 未修改 PostgreSQL 权威 Schema；未新建 Outbox；未改 Worker；未重做飞书同步；未执行历史迁移；未连接生产库。
- 主体后端所有业务查询仍通过统一 Express → PG 访问；本轮未发现直接写飞书或第二权威源的实现变更（代码静态核对范围内）。
- 外部接口不匹配项详见 `SPRINT09-EXTERNAL-DEPENDENCIES.md`。