# MIGRATION-AUDIT · HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01

- 最终候选 HEAD：`f1517b8996484d9effd83282116a7981562f5d5e`
- 基线 HEAD：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`
- 结论：本机隔离迁移回归 **PASS**；生产数据库账本/结构/迁移执行 **NOT_RUN / NOT_VERIFIED**。
- 本轮未新增、未修改任何正式迁移文件，未修改 `hazards` 表结构；安全总览修复仅使用正式迁移已定义字段 `hazards.responsible_dept_id`。

## 1. 正式迁移清单（11 个）

`001`、`005`、`006`、`007`、`008`、`009`、`010`、`011`、`012`、`013`、`014`（`002/003/004` 为历史空号）。迁移清单与磁盘一致性由 `w2-b-sql-migration-guard`、`r04-t3-schema-compat-audit` 等 138 项治理/健康/迁移静态测试在最终 HEAD 复核通过。

`server/db/audit/t3-schema-compat-audit.json` 在最终集成树上由 `server/scripts/audit-t3-schema-compat.cjs --out server/db/audit/t3-schema-compat-audit.json` 重新生成；审计统计 `scannedJsFiles=1144`、`scannedSqlSourceFiles=212`、`totalOccurrences=3665`（包含本轮新增测试/服务引用），无未解释的 schema 漂移。

## 2. 最终 HEAD 真实 PostgreSQL 迁移实测（隔离集群 55437）

基础：4 个新建隔离库 `test_ac01_final_d1..d4` 先执行 stage1 基线补齐（复用仓库 bootstrap 流程），再执行正式迁移链；未触碰其他任务库或生产库。

### 2.1 全新库初始化（`test_ac01_final_d1`）

- 应用版本：`001,005,006,007,008,009,010,011,012,013,014`，共 **11** 条。
- 账本 `public.schema_migrations`：**11** 条，文件 SHA256 与账本逐一匹配 **11/11**（`shaAllMatch=true`）。
- 对象计数：tables **204**、views **12**、indexes **950**、foreign keys **57**、check constraints **1390**、triggers **21**、sequences **187**。
- 日志：`TEST-LOGS/final-d-verify.log`（内含 `HEAD=f1517b89…` 与 JSON 结果）。

### 2.2 二次执行幂等（`test_ac01_final_d2`）

- 首次完整链应用 11 条；随后在同一库再次逐版本执行正式链：`appliedCount=0`、`appliedVersions=[]`、`ledgerCount=11`。
- 日志：`TEST-LOGS/final-d-idempotent-2.log`。

### 2.3 失败回滚（`test_ac01_final_d3`）

- 模拟迁移事务内先建表后触发不存在表错误：失败信息 `relation "public.__no_such_table_xyz" does not exist`；事务 `ROLLBACK` 后 `rolledBack=true`、`dirtyTablePersisted=false`、`ledgerCount=0`，无脏对象、无账本半记录。
- 日志：`TEST-LOGS/final-d-verify.log`。

### 2.4 可逆迁移 down / reapply（`test_ac01_final_d4`）

- 全链应用后 ledger=11；执行 `006` down 返回 `{version:"006",status:"rolled_back"}`；ledger=10，审计表 `sys_operation_log` 保留（`auditTableKept=true`）；reapply `006` 后 ledger 恢复 11。
- 说明：`011/012` 承载业务数据不可自动 down；`013` 为不可逆数据迁移（回填 + NOT NULL 提升）；`014` 为可观测列增量。生产包装器禁止 `--down`/`--rollback`/`--to`，结构回退须备份恢复演练与单独审批。
- 日志：`TEST-LOGS/final-d-verify.log`。

## 3. 首页统计 schema 一致性（任务 E）

- 缺陷：`safetyOverviewService.js` 查询 `hazards.org_unit_id`，正式迁移链 `public.hazards` 无此列；全新库实测 `42703 column "org_unit_id" does not exist`。
- 修复：改用正式迁移 `012_runtime_module_tables.sql:379` 定义（索引 `:392`）的 `hazards.responsible_dept_id`（BIGINT → `hse_org_unit.id`），与 `hazardScope.js:13-16` 组织链口径一致；未新增字段。
- 其余引用表/列在 `test_ac01_e_fresh`（全新库，11 条账本）与 `test_ac01_e_mig`（迁移后种子库）经 `information_schema` 核对齐备；10 张表全部查询可执行。
- 错误语义实测：缺表/缺列 → `schema_missing`（不计 0）；非连接异常 → `error`；整体 DB 不可达 → `err(-1) DATABASE_UNAVAILABLE` 且无伪零 payload；鉴权无用户 401、未知角色 403、授权角色放行。
- 日志：`TEST-LOGS/final-overview-fresh.log`、`final-overview-mig-seed.log`、`final-overview-unavailable.log`（均在最终 HEAD `f1517b89…` 运行）。

## 4. 生产迁移状态

| 项目 | 状态 | 证据 |
|---|---|---|
| 生产 PG 只读结构/账本/SSL/角色/归档/关键表行数 | `NOT_RUN` / `NOT_VERIFIED` | 未连接生产；只读 SQL 见 `PRODUCTION-READINESS/01-tencent-pg-readonly-audit.sql` |
| 生产旧库兼容性与升级路径 | `NOT_VERIFIED` | 静态推演仅覆盖重复建表 `hazards`/`sys_operation_log` 有存在性守卫；生产实际 schema 未采集 |
| 生产迁移执行与回滚 | `NOT_RUN` | 未执行，未申请生产变更授权 |
| 备份/PITR/恢复演练 | `NOT_RUN` / `NOT_VERIFIED` | 清单见 `PRODUCTION-READINESS/03-*.md`、`04-*.md` |

> 生产状态保持 `PRODUCTION_NOT_READY`；本机迁移回归通过不等于生产数据库已核验或已获上线批准。
