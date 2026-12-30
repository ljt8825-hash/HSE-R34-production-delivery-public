# HSE PostgreSQL 集成测试与 Schema 漂移报告（LOCAL-POSTGRESQL-INTEGRATION-REPORT）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-01
- 执行日期：2026-12-30（Asia/Shanghai）
- 测试实例：独立 PostgreSQL 17.10，`127.0.0.1:55436`，数据库 `test_hse_local_01`，用户 postgres，-A trust；未连接任何腾讯云/生产库。
- 候选工作树：`F:\hse-production-acceleration-01\worktrees\candidate`（起始 HEAD `009debc40219a0dce88f92b5e109da5181398b94`）

## 1. PostgreSQL 集成测试结果

| 测试套件 | 命令（关键参数） | 结果 | 退出码/耗时 | 日志 | 结论 |
| --- | --- | --- | --- | --- | --- |
| Sprint-05 PG Outbox 链路（此前 3 项失败） | `npx jest --config jest.integration.config.js --runInBand --runTestsByPath __tests__/sprint05-pg-outbox-chain.test.js` | 3 passed / 3 total | 0（定向合跑 21.8s） | `logs\pg-integration-sprint05.log`、`logs\pg-integration-targeted.log` | `PASS`（依赖本地 shim 补齐 employee.department 与 employee_assignment/hse_org_unit） |
| External Record Map 并发 | 与上合跑：`__tests__/external-record-map-concurrency.integration.test.js` | 6 passed（合共 2 suites / 9 tests passed） | 0 | `logs\pg-integration-targeted.log` | `PASS` |
| Worker PG 运行时专项（r03-pg 13 用例） | `npx jest --config jest.r03-pg.config.js --runInBand --runTestsByPath __tests__/r03-pg/r04-t0b-pkg2-outbox-runtime.test.js` | 13 passed / 13 total | 0 / 4.248s | `logs\worker-runtime-pg-test.log` | `PASS`（修改测试端口硬编码后） |
| 普通非 unit PG 集成全量（64 文件） | `npx jest --config jest.integration.config.js --runInBand` | 1 pass / 40 fail 后中止（`process.exit(1)`） | 1 / 60.8s | `logs\pg-integration-full.log` | `FAIL`（本地最小 schema 无法满足大量历史集成测试；不冒充通过） |
| 迁移 runner 首次/复跑 | `node db\migrations\run-migrations.cjs --up` | 首次登记 7 条；复跑输出 `[]` | 0 / 0 | `logs\migrations-up-clean.log`、`logs\migrations-repeat.log` | `PASS`（在本地 shim 前提下幂等） |
| 测试库重建 | `dropdb`/`createdb` + SQL 序列 | 进程 exit 0；unified_schema 有历史视图 ERROR；shim 后可用 | 0 | `logs\db-rebuild.log` | `PASS_WITH_GAPS` |

### 1.1 此前 3 项失败的复核结论

原问题：隔离 PG 上 `employee.department` 字段不存在，导致 Sprint-05 Outbox 集成 3 项失败。本次核实：

1. 候选仓库 `server/sql/hse_employee_master_v59_migration.sql` 创建的 `public.employee` 表没有 `department` 列（13 列），干净测试库确认缺列。
2. 但代码/测试仍直接使用该列：
   - `server/__tests__/sprint05-pg-outbox-chain.test.js:92`：`INSERT INTO public.employee (employee_code, name, department, is_deleted)`；
   - `server/services/attachmentService.js:62`：`SELECT id, department, is_deleted FROM public.employee WHERE id = $1`；
   - `server/services/activityService.js:521`：`SELECT name, employee_code, department, is_deleted FROM public.employee WHERE id = $1`；
   - `server/scripts/r04-legacy-migration.cjs:147`：`SELECT id, employee_code, name, department FROM public.employee`。
3. 同时另一处较新代码 `server/services/mobileV1OpsService.js` 已显式注释并使用新组织模型：`employee_assignment` + `hse_org_unit` 取部门，且注明“employee 表没有 department 列”。说明这是**新旧组织模型并存导致的历史 Schema/代码漂移**，不是单纯测试过期。
4. 本次仅在隔离库临时 `ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS department varchar(100)`（本地 shim），并补最小 `employee_assignment` / `hse_org_unit`，随后 Sprint-05 3 项全部通过；未给正式库加字段、未伪造候选迁移。
5. 结论：该缺口**影响首发功能可信度**——若某环境按仓库迁移从零部署，附件部门查询、活动提交后的姓名/部门展示、旧数据迁移脚本会因缺列报错；若生产库历史已有该列则暂时不暴露，但仓库迁移不可自洽，必须由 DBA 核实生产实际列与组织模型权威来源后，选择“补正式迁移/回填列”或“把旧代码改到 employee_assignment/hse_org_unit”，不能以本地 shim 代替。列为 **P0 发布前必须闭合**。

## 2. 仓库 SQL 自洽性问题（已实测）

| # | 现象 | 证据 | 影响 | 分级/处置 |
| --- | --- | --- | --- | --- |
| 1 | `employee.department` 定义缺失 vs 运行时代码/测试使用 | 上述 SQL 与代码行；本地 shim 后测试通过 | 从零部署缺列；旧新组织模型数据源不一致 | **P0 兼容性/迁移缺口**；本地 shim，不修改正式库；需 DBA/业务确认后修复候选迁移或代码 |
| 2 | `sql/unified_schema.sql` 末尾视图依赖 `file_records`/`import_logs`，候选仓库 SQL 未定义 | `logs\db-rebuild.log`：`psql:...unified_schema.sql:675 ERROR: relation "file_records" does not exist`、708-714 行 `import_logs does not exist` 等；psql 默认继续导致 exit 0 | `unified_schema.sql` 不能作为完整 bootstrap；完整非 unit 集成大量因缺表/视图失败 | **P0 环境可复现性缺口**；本地仅使用其能建出的旧表子集 + shim；正式需补全基线 schema 或明确生产 DDL 来源 |
| 3 | `sys_operation_log` 结构冲突：`unified_schema.sql` 建旧表无 `user_id`，迁移 `006_r04_dual_deploy_audit_table.sql` 依赖 `user_id` | 首次跑 `run-migrations.cjs --up` 失败：`column "user_id" does not exist`；检查 006 期望新版审计表 | 干净数据库顺序 bootstrap/runner 失败；审计日志不可用 | **P0 静态 bootstrap 缺陷**；本地 shim `DROP TABLE sys_operation_log CASCADE` 后 006 重建；需在正式迁移链修复（不本次改） |
| 4 | `hse_org_unit` / `employee_assignment` 基础表在候选仓库 SQL 中无 CREATE 定义 | `rg "CREATE TABLE.*(hse_org_unit|employee_assignment)"` 无命中；Sprint-05 `training/submit` 报 `relation public.employee_assignment does not exist`（首轮 500） | 从仓库无法完整初始化新版组织模型；员工归属/部门接口不可用 | **P0/P1 环境基线缺失**；本地 shim 建最小表后 Sprint-05 通过；正式需 DBA 提供权威 DDL 并纳入迁移 |
| 5 | 测试套件 `hse-employee.roster-position.test.js` 直接 `process.exit(1)` 中止全量集成测试，且部分测试失败清理会删除表 | `logs\pg-integration-full.log` 60.8s 中止；随后检查发现 `employee` 等表被删，已重建 | 全量集成不可稳定重复；测试库需独立重建 | P1 测试治理；未本次重构，记录为阻断全量集成原因 |

## 3. 本地兼容 shim 清单

文件：`F:\hse-local-test\local-bootstrap-shims.sql` 与候选仓库副本 `scripts/local-test/sql/local-bootstrap-shims.sql`：

```sql
DROP TABLE IF EXISTS public.sys_operation_log CASCADE;
ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS department varchar(100);
CREATE TABLE IF NOT EXISTS public.hse_org_unit (...);
CREATE TABLE IF NOT EXISTS public.employee_assignment (...);
```

- 仅用于 `test_hse_local_01` 本地隔离测试；未写入候选迁移目录、未修改正式数据库、未用于生产。
- 使用后 Sprint-05 3/3、external-record-map 并发、Worker PG 13/13 通过；但报告明确保留上述 P0/P1 真实缺口。

## 4. 可重复性与测试数据清理

- 重建脚本/流程：停后端/Worker → `dropdb -h 127.0.0.1 -p 55436 -U postgres test_hse_local_01` → `createdb` → 依次 `auth_schema.sql`、`hse_employee_master_v59_migration.sql`、`unified_schema.sql`（记录已知历史 ERROR）、`local-bootstrap-shims.sql`、001/005/006/007/008/009/010 → `run-migrations.cjs --up` → `seed-minimal.sql`；实际已执行一次并后续定向套件通过。
- 迁移台账表 `schema_migrations` 7 条：001/005/006/007/008/009/010；重复运行 `--up` 输出 `[]`。
- 审计/隔离：所有数据为合成数据；未复制正式库数据；未读取/输出生产密码或 Token；未连接腾讯云。

## 5. 总结

- 之前已知的 `employee.department` 3 项失败，在技术上通过本地 shim 恢复测试执行并全部通过，但根因确认为**候选仓库代码/迁移/基础 DDL 不一致**，不是普通环境噪声；连同 `sys_operation_log`、`file_records/import_logs`、组织表缺失，构成发布前 P0 兼容性与可部署性缺口。
- 本次不修改正式库、不伪造迁移；建议下一阶段由 DBA 提供生产权威 DDL 快照，逐项裁决：`employee.department` 取舍、`sys_operation_log` 版本统一、组织表纳入正式迁移，并在修复后重跑全量 PG 集成。
