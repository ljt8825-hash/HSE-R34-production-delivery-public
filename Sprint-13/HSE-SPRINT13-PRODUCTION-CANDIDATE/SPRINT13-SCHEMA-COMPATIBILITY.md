# SPRINT13-SCHEMA-COMPATIBILITY — 兼容性现状分析（候选迁移 01/02 × 仓库 DDL 来源）

| 项 | 内容 |
| --- | --- |
| 工作线 | Sprint-13 WP-A 只读审计 |
| 基线 | `integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`） |
| 隔离环境 | PG `127.0.0.1:55432`（trust）；只读核对；未连 5432/生产；未 DROP 其他 WP 库 |
| **总体兼容性结论** | **不可判定权威兼容（EXTERNAL_BLOCKED）**：权威 DDL/指纹/清单缺失，无法做基线对照；本轮仅完成候选迁移与仓库既有脚本的静态来源对照与隔离库现状登记 |

> 非权威声明：下文出现的隔离库表数/行数/哈希均为历史候选链与运行期 `ensureTables` 混合形成的**隔离快照**，**不是正式权威 Schema，不作为对照基准**。本轮未按权威 DDL 重建，未补造 BASE `users/employee`。

---

## 1. 当前可验证 vs 不可验证

### 1.1 当前可验证（静态核对，已完成）

| # | 可验证项 | 结果 | 证据坐标 |
| --- | --- | --- | --- |
| V1 | 仓库内是否存在 BASE `users`/`employee` 权威建表语句 | **不存在**：`*.sql` 正则 `CREATE TABLE public.(users|employee)` 0 命中 | `sql/auth_schema.sql` 为早期草案（无 `employee` 建表、含默认 admin 种子） |
| V2 | 正式账本文件清单与执行器防呆 | 7 个正式迁移（001,005–010）+ 7 个 rollback；执行器强制 `test_` 库名、二次核对 `current_database()`、拒绝默认 5432 端口、文件 SHA256 对账 | `server/db/migrations/run-migrations.cjs` |
| V3 | 候选 01/02 与仓库既有脚本的来源对照 | 见 §2 逐项表；候选结构定义均可追溯到仓库既有脚本或明确标注的代码漂移点 | `server/sql/pending-approval/` |
| V4 | 候选引用来源文件存在性 | 6 个来源文件全部存在（§2 来源列） | 见 §2 |
| V5 | 运行期 DB 驱动与小程序直连 | 运行期仅 `pg` Pool；`miniprogram/` 无 DB 连接配置 | `server/config/db.js:22`；`miniprogram/` 检索 0 命中 |
| V6 | 隔离库现状只读登记 | `test_hse_sprint12_mig_v2` 169 基表 / 7 账本行；`test_hse_sprint13_base` 166 基表 / 7 账本行（非权威） | psql 只读 `information_schema` / `schema_migrations` |
| V7 | 飞书/WPS 反向写路径静态扫描 | `feishuSyncClient.js`、`feishuBitableClient.js` 无 PG 写语句；WPS pull 单向且双闸 fail-closed | 见 STATUS 报告 §3 |

### 1.2 当前不可验证（权威基线缺失，NOT_RUN / EXTERNAL_BLOCKED）

| # | 不可验证项 | 原因 | 解锁条件 |
| --- | --- | --- | --- |
| N1 | 空库按权威 DDL 可复现重建 | 权威全量 DDL 未交付；001 外键目标 `users/employee` 缺失 | D1 权威 DDL + D3 账本到位 |
| N2 | 隔离库指纹与权威指纹逐位比对 | 无权威冻结指纹（D2 缺失）；现有 169 表/553 行快照不可作基准 | D2 指纹交付后复算对照 |
| N3 | 全量表/列/约束/索引差异判定 | 无权威清单（D4 缺失），无法归类 COMPATIBLE / NEEDS_MIGRATION / BUSINESS_CONFIRMATION_REQUIRED / BLOCKED | D4 清单交付后逐项 diff |
| N4 | 候选 01/02 在权威基线上的往返（up/幂等/down/up）兼容 | 候选链未入正式账本、未独立审批；权威基线未到位 | D1–D4 到位 + 候选审批留痕后隔离复跑 |
| N5 | 生产/准生产 Schema 与仓库定义一致性 | 无生产只读账号、未连生产库；生产实际结构不可见 | 生产只读账号 + 只读核验 SQL 授权执行 |
| N6 | 接口/事务/异步/存储契约与实现一致性 | 契约未成文（D5/D6/D7/D8 缺失） | 契约交付后按用例核对 |

## 2. 候选迁移 01/02 × 仓库 DDL 来源对照

> 候选链位于 `server/sql/pending-approval/`，状态 `EXTERNAL_APPROVAL_REQUIRED`，未登记 `schema_migrations` 账本。分类沿用 Sprint-12 口径：**B** 主体代码/SQL 漂移；**C** 历史迁移缺失（仓库已有定义未在基线库应用）。

### 2.1 候选 01 — `20261229_sprint12_schema_drift.sql`（8504B，SHA256 `ab848ca6beee454197fd2412ccdae790b59db8603bb7c0479f789251aa9aeb90`）

| 序 | 候选结构变更 | 分类 | 仓库 DDL / 代码来源 | 来源对照结论 |
| --- | --- | --- | --- | --- |
| 01-1 | `menus.is_deleted BOOLEAN NOT NULL DEFAULT FALSE` | B | 建表来源 `sql/migrate_rbac.sql`（`menus` 建表无该列）；消费方 `server/routes/menus.js` 多处 `WHERE is_deleted = false` / `UPDATE ... is_deleted` | 来源存在；仓库 DDL 缺列，与服务端 SQL 漂移；候选为幂等补列，未改权限语义 |
| 01-2 | `employee.employment_relation VARCHAR(50)`、`employee.leave_date DATE` | B/C | 仓库既有 SQL 无这两列；历史碎片 `sql/alter_employee_relation_status.sql` 仅有不同名 `employment_relationship_status`；消费方 `employeeService` / `employeeProfileService` / `siteMgmtService` / `ruleEngine.violationTargetResolver` | 来源存在性确认；列名为服务端口径，与历史碎片不同名；归类 B（漂移）+ C（历史未落地） |
| 01-3 | `hse_assessment_category_limit.target_role VARCHAR(20) NOT NULL DEFAULT 'manager'`；单列唯一约束升级为复合唯一索引 `(category, target_role)` | B | 建表来源 `server/sql/sprint_category_limit_engine.sql`（仅 `category/max_deduct/remark`，无 `target_role`）；消费方 `ruleEngine/categoryCap.js` `WHERE category=$1 AND target_role=$2` | 来源存在；仓库 DDL 缺列与复合唯一；候选含历史行回填归一与旧约束摘除 |
| 01-4 | `hse_assessment_score.metric_id DROP NOT NULL` | B | 来源 `server/sql/sprint10d2_assessment_init.sql`（`metric_id` NOT NULL）；消费方 `assessmentScoringEngine.ensureTargetScoreRecord` 对 `AUTO_TOTAL_SNAPSHOT` 聚合行写 `metric_id = NULL`；score 与 metric 间无外键（已核验） | 来源存在；放宽 NOT NULL 不破坏引用完整性；分类 B |
| 01-5 | `hse_assessment_event_log` 建表 + 3 索引 + 禁删触发器 | C | 来源 `server/sql/sprint_assessment_auto_init.sql:20`（表/唯一键/索引/触发器定义一致） | 来源存在；候选列、`uq_assessment_event` 唯一键、3 索引、`prevent_assessment_event_delete` 触发器与来源对齐；分类 C（仓库已有定义未在基线库应用） |

### 2.2 候选 02 — `20261229_sprint12_schema_drift_02_assessment_tables.sql`（6937B，SHA256 `d929e7c5c9da051a262de6c9ad5ebf6045430ccd12171ee6beba3439ddffc05f`）

| 序 | 候选结构变更 | 分类 | 仓库 DDL / 代码来源 | 来源对照结论 |
| --- | --- | --- | --- | --- |
| 02-0 | 前置 `set_updated_at()` 触发器函数（缺失才补建，不覆盖既有定义） | C | `server/sql/_132_hse_assessment_metric_rule.sql`、`sprint10d2_assessment_init.sql` 依赖 | 来源存在；候选仅在函数缺失时创建，避免覆盖 |
| 02-1 | `hse_assessment_metric_rule` 表 + 4 索引 + `trg_metric_rule_updated_at` 触发器 | C | 来源 `server/sql/_132_hse_assessment_metric_rule.sql:25`（列/类型/默认值/注释一致） | 列与类型逐项对齐；索引名差异：来源 `idx_rule_valid_time` → 候选 `idx_metric_rule_valid_time`（基线 `hse_assessment_rule` 已占用该索引名，PG 索引名 schema 内全局唯一），列与口径不变；分类 C |
| 02-2 | `hse_sanwei_score_monthly` 空表脚手架（不回填数据） | C | 来源 `server/migrate-sanwei-analysis.js:16`（`CREATE_TABLE`，列/唯一约束 `(month, town)` 对齐） | 来源存在；候选列与唯一约束对齐；注：来源脚本为历史独立迁移，硬编码 `g:/hse-dashboard/server/.env` 与 `config/db` 路径，未入正式账本；扣分行仍以 `hse_assessment_deduction` 为权威 |
| 02-3 | `hse_assessment_category_limit` 运行期列 `deduct_target / sort_order / rule_count / rule_names / rule_items` | B | 路由 `ensureSchema` 与既有 `migrate-*` 脚本口径；`target_role` 已在 01 补齐，本段不重复 | 来源口径在代码/既有脚本；候选幂等补列；分类 B |

### 2.3 其余待审批候选（同目录，本轮仅登记，未展开对照）

| 文件 | 大小 | 状态 | 说明 |
| --- | --- | --- | --- |
| `20261201_accident_closure_schema.sql` | 4071B | EXTERNAL_APPROVAL_REQUIRED | 事故业务闭环结构前置条件（补列/索引） |
| `20261201_accident_closure_schema_preconditions.md` | 2451B | 说明 | 前置条件说明 |
| `20261204_hazard_inspection_link.sql` | 2625B | EXTERNAL_APPROVAL_REQUIRED | hazards 与 hazard_record 稳定关联列/外键索引 |
| `20261229_accident_aux_tables.sql` | 6096B | EXTERNAL_APPROVAL_REQUIRED | 事故附属表（附件/版本履历/调查台账）补齐；rollback 配对 |
| `pending-approval/rollback/` | 3 文件 | 配对回滚 | 01、02、事故附属表回滚脚本 |

## 3. 隔离库指纹非权威声明（明确口径）

- 公开仓库 `Sprint-12/.../schema-fingerprint-sprint12-candidate.json`：来源库 `127.0.0.1:55432 / test_hse_sprint12_mig_v2`，`tableCount=169`、`totalRows=553`；本轮只读复核该库 **169 基表、`schema_migrations`=7**，与快照表数一致。
- 该指纹由 Sprint-12 候选链 + 运行期 `ensureTables` 引导建表 + 历史种子数据混合形成，**未经权威 DDL 重建验证**；其中 `employee`(2 行)、`users`(3 行)、`menus`(32 行)、`hse_assessment_plan_item`(168 行) 等为隔离测试/种子行，不代表生产数据分布。
- **不得**将该 169 表 / 553 行或任何隔离库哈希作为权威对照基准、回滚门禁基准或生产 Schema 证明；权威指纹须由 D1 权威 DDL 在隔离环境复算产出（D2）。

## 4. 权威到位后的复验清单与预期判据

| 步 | 复验动作 | 预期判据 |
| --- | --- | --- |
| R1 | 归档 D1–D8 交付物，逐文件 SHA256 登记；扫描密钥/个人信息/生产数据 | 无未授权敏感信息；版本/来源/责任人可追溯 |
| R2 | 隔离 PG 55432 新建 `test_` 前缀库，按 D3 账本逐版本 fail-closed 上滚（空库起点） | 无 `relation does not exist`；每版本事务完整；账本登记版本 + SHA256；失败即整体回滚 |
| R3 | 复算表/列/约束/索引规模与关键对象哈希 | 与 D2 权威指纹逐位一致；偏差有书面裁定 |
| R4 | 隔离库清单与 D4 权威清单逐项 diff | 差异对象归类 COMPATIBLE / NEEDS_MIGRATION / BUSINESS_CONFIRMATION_REQUIRED / BLOCKED，DBA 签字 |
| R5 | 候选 01/02（及其余待审批候选）在权威基线上往返：up01→up02→幂等→down02→down01→up01→up02 | 全链成功；结构核验一致；幂等无副作用；回滚不触历史既有结构；登记账本版本与 SHA256 |
| R6 | 按 D5/D7 核对路由权限、数据范围、错误码与事务回滚；按 D6 核对 Outbox 状态机/租约/死信/映射回写；按 D8 核对附件存储一致性 | 用例通过；反向写 PG 业务表扫描无遗留；WPS/飞书方向符合契约 |
| R7 | 独立评审人复核差异与裁定记录，签字冻结基准 | 基准生效后，WP-B/C/D/E/F 方可据此验收；此前保持阻断/未运行 |

## 5. 边界声明

- 本轮未在隔离库按权威 DDL 重建；未把隔离 Schema/指纹称为权威；未补造 BASE 表；未连接生产/腾讯云/5432；未改 main / PR#7 / Sprint-08..12 证据；未 push、未上传、未部署切流。
- 本报告静态结论基于仓库工作树 `eca87301` 与远端只读查询；候选脚本的隔离往返结果引用 Sprint-12 既有证据，本轮未重跑。
