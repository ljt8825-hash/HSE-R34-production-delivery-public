# WP-A P0 测试数据库安全修复报告

## 1. 结论

已修复原 `fix03-miniprogram-release-e2e.cjs` 仅凭 `DB_HOST=127.0.0.1` 和数据库名包含 `test` 判断安全、固定 ID 9201–9205 预删除、无实际实例身份校验、无运行级清理的问题。**本地真实隔离 PG 验证通过：小程序发布 E2E 36/36 PASS（exit 0），清理后所有本轮表残留为 0。**

## 2. 安全实现（`server/scripts/lib/fix03-test-safety.cjs`）

1. **严格白名单**：仅允许数据库 `test_hse_fix03_e2e`、`test_hse_fix03_safety`、`test_hse_fix03_fp`；仅允许回环主机 `127.0.0.1`/`::1`；仅允许端口 `55433`；仅允许用户 `postgres`。任意 `test_*`、`safety_dashboard`、生产库、远程主机、5432 等均拒绝。
2. **写入前真实实例身份查询**：在第一条 DELETE/INSERT/UPDATE 前执行单条 SELECT 读取 `current_database()`、`current_user`、`inet_server_addr()`、`inet_server_port()`、`current_setting('port')`、`version()`、`pg_is_in_recovery()`；必须库名完全匹配、服务端地址为回环、服务端/监听端口均为 55433、用户为 postgres、版本为 PostgreSQL 17、非备库/恢复中。
3. **端口转发/SSH 隧道拒绝**：即使客户端配置 `127.0.0.1:55433`，只要 `inet_server_addr()` 返回非回环地址（如 `10.1.2.3/32`）或为空无法确认，均拒绝。
4. **唯一运行命名空间**：每次运行生成 `FIX03-E2E-<epoch>-<hex>`、唯一手机号段、唯一员工编码、唯一 mock OpenID、唯一 AppID、唯一幂等键和历史附件 token；所有员工/用户 ID 由数据库序列分配，不再硬编码/预删除 9201–9205。
5. **占用检查**：首次写入前查询 employee/users/wechat_user_bindings/hazards 是否占用本运行命名空间；存在即 `TEST_NAMESPACE_COLLISION` 拒绝。
6. **运行级清理**：`cleanupRun` 仅按本轮捕获的员工/用户/隐患/附件/巡检 ID、OpenID 和手机号删除 `outbox`、`hazard_versions`、审计、隐患、巡查、附件、绑定、登录尝试、用户、员工；不使用固定 ID 区间、不删除非本轮数据。正常结束、异常和信号（SIGINT/SIGTERM/SIGHUP）走同一清理路径；进程硬杀无法执行 JS 的场景下，下一轮使用新命名空间且绝不清理旧数据，可按 runTag 人工定向恢复。
7. 修复清理脚本发现的实际列错误：`grid_inspection_records` 无 `description` 列，改为仅按本轮捕获 ID 精确删除。

## 3. 拒绝测试证据

- 单测：`server/__tests__/fix03-test-db-safety.unit.test.js`（Jest 全量中通过）；覆盖非白名单库名（含生产 `safety_dashboard`/`hse_production`/`test_other`）、远程主机、端口 5432/55432、非白名单用户、未知身份、库名不匹配、远程地址/端口转发、空地址、端口不匹配、监听端口不匹配、用户不匹配、非 PG17、备库、命名空间占用；均断言零写入 SQL。
- 真实 PG 集成拒绝：`logs/fix01-test-db-safety-integration.log`、`evidence/fix01-test-db-safety-integration-report.json`，`allPass=true`，exit 0：
  - `non_whitelist_db`、`production_db_name`、`remote_host`、`wrong_port` 在连接前拒绝，相关表计数前后不变；
  - `connected_identity_mismatch` 在真实连接后 `TEST_DB_NAME_MISMATCH` 拒绝，表计数不变；
  - `occupied_namespace` 在真实占用行存在时 `TEST_NAMESPACE_COLLISION` 拒绝，拒绝前后表计数不变。
- 中断清理恢复：子进程在 `test_hse_fix03_safety` 写入本轮命名空间员工+用户（各 1 行），父进程发送受控 `SIMULATE_INTERRUPT` 触发与信号相同的应急清理路径；子进程 exit 0，`residual={employee:0, users:0}`，表计数恢复基线。

## 4. E2E 身份与清理证明

- 报告：`evidence/fix01-miniprogram-release-e2e-report.json`；日志：`logs/fix01-miniprogram-release-e2e.log`；**36/36 PASS，exit 0**。
- `dbIdentity`：`database=test_hse_fix03_e2e`、`username=postgres`、`serverAddr=127.0.0.1/32`、`serverPort=55433`、`listeningPort=55433`、`version=PostgreSQL 17.10`、`inRecovery=false`、`verifiedBeforeWrite=true`。
- `cleanup.ok=true`，`residual={employees:0, users:0, bindings:0, hazards:0, patrols:0, attachments:0, outbox:0, versions:0}`；本轮删除仅命中本轮创建的 outbox 9、versions 11、audit 7、hazards 2、patrol 1、attachments 1、bindings 4、login_attempts 4、users 5、employee 5。

## 5. 边界

所有验证仅使用本地 127.0.0.1:55433 隔离 PostgreSQL 17 和合成数据；未连接生产、未写入生产、未触碰真实员工数据。
