# 03 WP-B 本机隔离生产运行环境回放

## 1. 环境条件

- Windows 本机，Node `v22.23.2`（满足根 `package.json` engines `>=22.18.0`），PostgreSQL 17 二进制位于 `D:\PostgreSQL\17\bin`。
- `docker` / `docker compose`：本机不可用（`Get-Command` 无结果）；按用户约束未改虚拟化、未要求重启。
- 隔离原则：独立数据目录、端口 55433、独立测试库 `test_hse_fix03_iso`、独立 Express 端口 15854、独立随机测试密钥；未连接腾讯云生产库、未使用生产凭据、未连接真实飞书。

## 2. 启动与回放步骤

1. `pg_ctl` 启动既有本机隔离 PG 数据目录（复用 FIX02 隔离目录，仅本机测试；参数含 `fsync=off/synchronous_commit=off` 等仅限隔离慢盘，不用于生产）。
2. 由隔离模板库创建 `test_hse_fix03_iso`；运行 `tools/isolated-launch.cjs`：先 `SELECT current_database(), inet_server_port()` 与 `testConnection()` 校验真实 DB，否则 fail-closed 退出。
3. 运行 `tools/replay-api-flow.cjs`：健康检查、匿名 401、admin/manager 权限、隐患闭环、事故登记调查整改结案、三违登记整改复核，并核对 Outbox 5 条。
4. 运行 `tools/outbox-integration.cjs`：Worker 消费/失败回滚/幂等/重试/死信/重放/并发/租约恢复（详见 02）。
5. 停止并重启 Express，运行 `tools/restart-check.cjs` 检查数据持久性。

## 3. 实测结果

| 项 | 结果 | 证据 |
|---|---|---|
| 全新隔离库初始化/模板恢复 | PASS（模板库含 169 表） | `logs/pg-reset-fix03-db.log`、`logs/pg-create-fix03-db.log` |
| Express 健康检查 | PASS：`/api/health` 200 status=ok | `evidence/api-replay-fix03.json` |
| 登录/权限 | PASS：登录 200，匿名 401，admin users 200，manager users 403 | 同上 |
| 隐患闭环 | PASS：创建→整改→提交复查→复查通过→关闭，库内 closed | 同上 |
| 事故登记调查整改结案 | PASS：investigations/rectifications 持久，结案状态写入 close_date | 同上 |
| 三违记录及审计 | PASS：创建→整改→复核，库内记录存在；`sys_operation_log=60` | 同上 |
| Outbox 生成/Worker 消费/失败重试/死信 | PASS：20 检查全过 | `evidence/outbox-integration.json` |
| Express 服务重启后数据持久性 | PASS：重启后登录 200；hazards=9 / accidents=4 / violations=3；Outbox done=12；map synced=6 | `evidence/restart-persistence.json`、`logs/express-iso-restart.out.log` |
| 数据库备份与恢复 | PASS：`pg_dump -Fc` exit=0，dump SHA256 `3a14933c7768e55583bd7e40f5399250a20a12ee22fdc3b5bcb58243830c6159`；`pg_restore --exit-on-error` exit=0；逐表 count+md5 比较 169/169 表、712 行、0 差异 | `evidence/db-compare-fix03.json`、`logs/pg-dump.log`、`logs/pg-restore.log` |
| 关键失败场景 fail-closed | PASS：错误 DB 端口 59999 启动退出码 1，日志 `DB_CONNECT_FAILED connect ECONNREFUSED`，不降级内存模式监听 | `logs/fail-closed-bad-db.log` |
| Docker/Compose 实际运行、容器重建 | **NOT_RUN**：本机无 Docker；未改虚拟化；Docker 运行态日志不适用 | — |

## 4. 隔离环境限制声明

- 原生 PG 隔离回放通过不等于 Docker Compose 运行态通过，也不等于腾讯云生产验证通过。
- 本机 PG 隔离实例使用非持久化优化参数且为本地测试库，不得复制到生产配置。
- 数据库 dump 文件 `F:\hse-sprint13-fix03\evidence\fix03_iso.dump` 为测试数据备份，仅用于恢复验证，不含真实生产数据/凭据；留存执行者本机目录，不随公开包上传（避免包体膨胀）。