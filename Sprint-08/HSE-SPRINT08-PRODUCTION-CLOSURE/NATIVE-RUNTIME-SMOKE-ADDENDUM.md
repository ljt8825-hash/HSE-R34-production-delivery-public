# 原生 Node.js + 隔离 PostgreSQL 冒烟补充记录

- 时间：2026-12-29（UTC+8）
- 性质：非生产、本地隔离补充冒烟；**不改变候选代码提交**，也不取代 `SPRINT08-TEST-RESULTS.md`
- 最终结论：仅完成部分原生运行态冒烟（`PASS_WITH_GAPS`）；完整隔离业务 E2E 仍为 **`NOT_RUN`**（既有隔离测试库 schema 不完整，不得以部分读写通过冒充业务闭环通过）

## 1. 环境与隔离措施

| 项 | 值 |
| --- | --- |
| 运行时 | Windows 本机，Node.js v24.18.0 |
| PostgreSQL | 本地隔离实例 17.10，`127.0.0.1:55432`（非生产、非 5432） |
| 测试库 | 克隆临时库 `test_sprint08_runtime`（模板：既有隔离测试库 `test_hse_fix07`，33 张 public 表） |
| 测试账号 | 仅在临时克隆库内创建合成账号 `sprint08_smoke_admin`（`role=hse_manager`），密码为合成测试值，不写入本记录 |
| Express 入口 | 候选提交 `ffc18173aedfd73a5518cda8969eae74e06e4185` 的 `server/app.js`，`PORT=15800`，`NODE_ENV=development` |
| 外部依赖 | `FEISHU_SYNC_ENABLED=false`、`WPS_SYNC_ENABLED=false`；未连接飞书/COS/生产数据库，未开启测试库之外的任何外部调用 |

## 2. 实际结果（未输出 token/密码/哈希）

| 请求 | HTTP | 业务 code/说明 | 判定 |
| --- | ---: | --- | --- |
| `GET /api/health` | 200 | `code=0`，`status=ok` | PASS（进程启动、DB 连接可用） |
| `POST /api/auth/login`（合成账号） | 200 | `code=0`，返回 token 但未记录 | PASS（统一 Express 登录链路可运行） |
| `GET /api/hazards`（无 token） | 401 | 未授权拒绝 | PASS（鉴权边界生效） |
| `GET /api/hazards`（带 token） | 200 | `code=0` | PASS（只读接口可访问） |
| `GET /api/personnel`（带 token） | 200 | `code=0` | PASS（只读接口可访问） |
| `GET /api/violations`（带 token） | 200 | `code=-1`（接口返回非成功业务码） | 未判 PASS（隔离 schema 数据/路由条件不完整，未继续写入） |
| `GET /api/accidents`（带 token） | 503 | `SCHEMA_NOT_READY` | 阻断：模板隔离库缺少事故模块所需 schema，未执行事故闭环 |
| `GET /api/mobile/v1/todos`（带 token） | 503 | 503（移动端所需 schema/关系不完整） | 阻断：未完成移动端闭环 |
| `GET /api/core/users`（带 token） | 403 | 403（合成角色权限范围限制） | 不判业务 PASS，需完整角色夹具验证 |
| `GET /api/core/roles`（带 token） | 500 | 500（隔离库缺少角色/权限相关结构或数据） | 阻断：完整角色矩阵未验证 |

## 3. 结论与限制

1. 本次仅证明：候选 `server/app.js` 可在原生 Node.js + 隔离 PostgreSQL 上真实启动、健康检查返回 200、合成 `hse_manager` 账号可登录，隐患/人员只读接口可返回 200，未授权请求返回 401。
2. `test_hse_fix07` 克隆库只有 33 张表，缺少事故、移动端待办、角色权限等完整业务 schema/种子数据，导致事故与移动端接口 `503 SCHEMA_NOT_READY`、角色接口 500；因此**不能据此判定核心业务流程、权限与数据隔离或完整隔离 PG 业务 E2E PASS**，`SPRINT08-PRODUCTION-BLOCKERS.md` 中 B-05 保持阻断，B-03/B-04 仍为 `NOT_RUN`。
3. 未写入/修改任何候选仓库文件；冒烟结束后已停止 Express 进程、确认 15800 端口释放，并 `DROP DATABASE test_sprint08_runtime` 清理临时克隆库；原隔离测试库 `test_hse_fix07` 与生产环境均未改动。
4. Docker Compose 真实运行态仍为 `NOT_RUN`：云主机虽有 root/命名空间能力，但 `apt` 锁被既有进程占用且无可用 Docker 引擎，未完成安装与构建，不伪造 Docker PASS；Docker 安装并非本轮主体重构前提。