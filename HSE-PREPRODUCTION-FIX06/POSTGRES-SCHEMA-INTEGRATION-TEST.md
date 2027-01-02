# FIX06 PostgreSQL 专用集成测试夹具报告（POSTGRES-SCHEMA-INTEGRATION-TEST）

状态：专用测试库与夹具已建立并实测通过；未连接生产数据库、未修改通用测试库。

## 1. FIX05 遗留问题

FIX05 `server/__tests__/r03-pg/r04-t3-schema-status.integration.test.js` 在通用测试库上 1/3 失败，原因：通用库 `employee` 缺 `department` 列（工具期望测试库具备 `employee.department` 等结构）。按要求不能让通用库污染或放宽断言，需建立隔离专用测试数据库/schema 与完整夹具。

## 2. 隔离环境与夹具

- 本机隔离 PostgreSQL 17.10，Windows 原生实例，仅监听 `127.0.0.1:55439`（新建独立数据目录 `F:\hse-preproduction-fix06\pgdata`；initdb `-U postgres -A trust -E UTF8 --locale=C`）；不使用生产 DB、不复用通用 `test_hse_fix03_safety` 库。
- 新增脚本：`deploy/fix06/setup-dedicated-schema-test-db.cjs`
  - 强制仅 `127.0.0.1/localhost`、非 5432 端口、专属库名 `test_hse_t0b_e_schema_01`、拒绝 `safety_dashboard`；
  - 通过 `pg_database` 查询实现幂等建库；在独立库内事务建 12 张表：
    `employee`（含 `id, employee_code, name, phone, department, is_deleted, created_at, updated_at` + 工号唯一索引 + department 索引）、`users`、`employee_assignment`、`hse_org_unit`、`training_activity_records`、`employee_induction_records`、`wechat_user_bindings`、`biz_attachments`、`pg_sync_outbox`、`external_record_map`、`attachment_storage_gc_tasks`、`schema_migrations`；
  - 写入 1 条夹具账本行 `000/fix06_dedicated_schema_status_fixture`（仅夹具库），满足 `schema_migrations.rowCount >= 1`；
  - 预期运行期字段来源于 `server/db/audit/t3-schema-compat-audit.json` 的 `runtime-static/runtime-dynamic + js-string-literal` 列引用；四个目标表期望列全部覆盖（`employee` 期望 `department, employee_code, id, is_deleted, name` 等）。
- 建库日志：`logs/setup-dedicated-schema-test-db.log`（`action: fixture_ready`, `tableCount: 12`, `ledgerRows: 1`），exit 0（`evidence/setup-dedicated-schema-test-db-exit.txt`）。

## 3. 测试执行与结果

首轮（漏设集成测试显式授权门控）：
- 命令环境 `DB_PORT=55439`、`R03_TEST_PG_DBNAME=test_hse_t0b_e_schema_01`；
- 结果：exit 1，门控拒绝 `ALLOW_INTEGRATION_TESTS 未设置为 "true"`，未建立数据库连接；日志 `logs/fix06-schema-status-integration-attempt1.log`，exit `evidence/fix06-schema-status-integration-attempt1-exit.txt`（保留）。

最终轮（显式授权本地隔离集成测试）：
- 命令：
  `cd F:\hse-preproduction-fix06\worktrees\code-fix06\server`
  `env: ALLOW_INTEGRATION_TESTS=true DB_PORT=55439 DB_NAME=test_hse_t0b_e_schema_01 DB_DATABASE=test_hse_t0b_e_schema_01 R03_TEST_PG_DBNAME=test_hse_t0b_e_schema_01 FEISHU_SYNC_ENABLED=false`
  `npx jest -c jest.r03-pg.config.js __tests__/r03-pg/r04-t3-schema-status.integration.test.js --runInBand`
- 结果：exit 0；**1 suite / 3 tests passed**（`logs/fix06-schema-status-integration.log`，exit `evidence/fix06-schema-status-integration-exit.txt`）：
  1. 子进程真实执行 `check-t3-schema-status.cjs --status`：exit 0、纯 JSON、`readOnly=true`、`notEvidenceOfProductionSchema=true`、`employee` 列列表（含 department）；
  2. status 报告列清单与 `information_schema` 直连只读查询完全一致（调用前后全 public 表行数/表清单快照不变，0 写入）；
  3. 对 `safety_dashboard` 或 `--expect-db` 不匹配的调用恒拒绝（exit 2、stdout 纯 JSON、不连接 DB）。

## 4. 全量 Jest 关联

重新生成 T3 审计 JSON（因新增 `server/__tests__/fix06-deploy-hardening.unit.test.js` 使被扫描 JS 文件数 1129→1130，运行期列引用/occurrences 不变仍 3718）：`logs/fix06-regenerate-t3-audit.log` exit 0。  
全量 Jest 第2轮：178 suites / 2872 tests 全部 PASS，exit 0（详见 `TEST-RESULTS.md`）。

## 5. 声明与未验证项

- 专用库测试结果仅代表本地隔离测试夹具可用性，**不是生产数据库结构证据**（工具输出固定 `notEvidenceOfProductionSchema: true`）。
- 未连接生产 PostgreSQL；生产 schema 兼容性必须由 DBA 提供只读账号执行 `PRODUCTION-PG-READONLY-AUDIT.sql`（FIX05 交付，仍为阻断 B01）。
- 未在 Linux VM 上运行 PostgreSQL server（VM 无 PG/psql 且 apt 不可用），本项为 Windows 本机隔离 PG 17.10 实测。
