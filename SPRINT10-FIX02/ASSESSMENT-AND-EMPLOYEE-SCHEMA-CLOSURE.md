> FIX02 说明（2026-12-29）：本文沿用 FIX01 已交付的权威缺口核对/迁移与恢复方案/生产只读核查模板；FIX02 未新增任何权威 Schema，未连接生产服务器或生产 PostgreSQL，未执行生产迁移、部署、重启或配置变更。FIX02 新提交仅为 PC 候选联调发现的 5 处代码修复（HEAD `df821d396156e460ea20ac9ecc1107665945c193`）。
# ASSESSMENT-AND-EMPLOYEE-SCHEMA-CLOSURE（HSE-SPRINT10-FIX01）

## 1. 范围

本报告关闭两项 Schema 缺口核查：
1. `hse_assessment_event_log` 缺失导致的月度考核事件日志降级；
2. `employee.employment_relation` 依赖问题。

原则：开发可验证的候选 DDL 在隔离库按显式顺序执行；仓库无权威定义的字段/表不擅自创建，标记 `EXTERNAL_APPROVAL_REQUIRED`。

## 2. `hse_assessment_event_log`

### 2.1 权威定义来源核查（实测/代码比对）

- 候选仓库文件：`server/sql/sprint_assessment_auto_init.sql`。
- 定义包含：`CREATE TABLE IF NOT EXISTS hse_assessment_event_log`、唯一键/索引、禁删触发器（trigger）。
- 依赖：`hse_assessment_metric` 由 `server/sql/sprint10d2_assessment_init.sql` 创建；另有 `set_updated_at()` 等基础函数/表依赖。
- 仓库中不存在双底座独立 DDL 交付文件；候选文件只能标记为“候选仓库定义（待双底座确认）”，不能声称已经是双底座权威结构。

### 2.2 缺陷关闭方式

- 在 manifest 中显式固定顺序：
  1. order 5：`server/sql/sprint10d2_assessment_init.sql`
  2. order 6：`server/sql/sprint_assessment_auto_init.sql`
  3. order 7–11：规则引擎表、种子、phase0/phase15/phase2
- `run-sprint10-migrations.cjs` 禁止目录字典序，确保 `auto_init` 永远晚于 `sprint10d2`。

### 2.3 隔离 PG 实测结果

库：`test_hse_fix01_e2e`（`127.0.0.1:55432`，PostgreSQL 17）。

- 首次执行 order 1–11 全部 `applied`；
- 二次执行 `appliedCount=11, results=[]`（幂等）；
- 后验 SQL（`schema-postverify.log`）：
  - `event_log=true`：`hse_assessment_event_log` 表存在；
  - `event_trigger=1`：禁删触发器存在；
  - `event_log_rows=0`（测试库无历史事件，属预期）；
  - `assessment_rule=true`、`rule_detail=true`、`assessment_target=true`、`rule_integration_status=1`、`rule_last_assessed_count=1`：规则引擎相关表/列已创建。

### 2.4 当前状态

- 隔离库缺陷关闭：`PASS`（表/触发器存在、顺序与幂等通过）。
- 权威定义状态：`CANDIDATE_REPO_DEFINITION_PENDING_DUAL_BASE_CONFIRMATION`（owner：双底座提供方 + DBA）。需提供方确认字段、唯一键、索引、触发器、保留与归档策略一致后，才可进入生产迁移清单。

## 3. `employee.employment_relation`

### 3.1 核查结果

- `server/db/migrations/`、`server/sql/` 中未发现 `employment_relation` 的版本化迁移/CREATE TABLE/ALTER TABLE 权威定义。
- 唯一发现：`server/scripts/import-employment-relation.cjs` 第 36 行运行时执行：
  `ALTER TABLE employee ADD COLUMN IF NOT EXISTS employment_relation varchar(40)`
  同一脚本还创建 `leave_date date`、`direct_supervisor varchar(50)`。
- 该脚本读取本地 Excel 和 `server/.env`，属于 ad-hoc 数据导入脚本，不是可重复执行、可审计、可回滚的权威迁移文件；不能作为生产 Schema 定义来源。
- 隔离库基线（Sprint-10 dump 恢复）中不存在该列；后验 `employee_employment_relation=0`，证明本轮未擅自加列。

### 3.2 代码依赖影响（静态比对）

- 代码/测试中存在对 `employment_relation` 的引用；若生产 Schema 无该列，相关员工导入/查询路径会失败。
- 本轮未修改该字段的类型、默认值或约束；未在测试之外执行 ad-hoc 导入脚本。

### 3.3 外部提供方必须确认的字段定义

请双底座提供方/DBA 提供版本化 DDL 并确认：
1. `employee.employment_relation`：类型（ad-hoc 脚本为 `varchar(40)`）、可空性、默认值、取值范围/枚举或字典约束、是否建索引；
2. `employee.leave_date`：类型（脚本为 `date`）、可空性、是否参与在职状态计算；
3. `employee.direct_supervisor`：类型（脚本为 `varchar(50)`）、是否外键/关联 employee，索引需求；
4. 上述字段是否属于双底座核心 Schema 的已发布版本，及对应迁移账本条目。

### 3.4 当前状态

`EXTERNAL_APPROVAL_REQUIRED`（owner：双底座提供方 + DBA）。开发侧未关闭，未伪造权威 DDL。

## 4. 结论

| 对象 | 开发侧动作 | 隔离 PG 证据 | 最终状态 |
|---|---|---|---|
| `hse_assessment_event_log` | 显式顺序 + 有序执行器 | 表存在、触发器 1、幂等通过 | 隔离库 PASS；权威归属待双底座确认 |
| `employee.employment_relation` / `leave_date` / `direct_supervisor` | 仅核查、不加列、不把 ad-hoc 脚本当迁移 | `employee_employment_relation=0` | `EXTERNAL_APPROVAL_REQUIRED` |
