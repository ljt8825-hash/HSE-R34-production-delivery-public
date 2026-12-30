# 数据模型统一决策报告（B1 / DATA-MODEL-UNIFICATION-DECISION）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-02 Task B1
- 日期：2026-12-30
- 基线：`ebb41f820c97d1fa55fe2941b102eeca90850fc9`；候选代码提交：`4bbf3940ca604d1cca34247ec62e2d77c87a8cf0`
- 证据日志：`F:\hse-local-test\logs\r2-blank-init.out`、`r2-t3-audit-regen3.out`、`F:\hse-local-test\logs\r2-final-sweep\summary.json`

## 1. 问题事实

- 真实 `public.employee` 表没有 `department` 列（实测字段见 `SCHEMA-DEPENDENCY-AUDIT.md`）。
- `server/services/activityService.js`（目标员工快照）、`server/services/attachmentService.js`（入职附件授权 `EMPLOYEE_INDUCTION_SELECT_SQL`）、`server/scripts/r04-legacy-migration.cjs`（员工迁移）旧 SQL 直接 `SELECT ... department ... FROM public.employee`，在真实 Schema 上会报 `column employee.department does not exist`，并导致 R03 集成/附件授权失败。
- `server/services/mobileV1OpsService.js` 已采用新组织模型：`employee_assignment` + `hse_org_unit`，并显式禁止直接读取 `employee.department`。
- 历史 R03 测试夹具通过 `INSERT INTO employee (..., department)` 造数，属于测试层旧模型假设，不是正式数据库结构。

## 2. 统一决策（Decision）

**决定：不向 `employee` 表添加 `department` 列；以 `employee_assignment` + `hse_org_unit` 为员工组织归属的唯一权威数据源，业务查询通过当前主任职关系派生部门兼容别名 `department`。**

规范口径（所有运行时查询统一）：

1. 过滤有效任职关系：`employee_assignment.employee_id = employee.id`、`is_current = true`、`COALESCE(is_deleted, false) = false`。
2. 排序取当前主归属：`ORDER BY is_primary DESC, start_date DESC NULLS LAST, id DESC LIMIT 1`。
3. 部门显示值：`COALESCE(NULLIF(btrim(ea.dept_name), ''), ou.org_name)`，其中 `ea` 为上述 lateral 子查询、`ou` 为 `hse_org_unit` 有效记录（`COALESCE(ou.is_deleted, false) = false`）。
4. 对外 SQL 列别名仍为 `department`，保持既有服务内部字段读取语义不变，但不再引用不存在的物理列。

## 3. 实施范围（仅候选分支，未改 main/PR #7/生产库）

| 文件 | 变更 | 说明 |
| --- | --- | --- |
| `server/services/activityService.js` | 目标员工校验/快照查询改为 `employee_assignment → hse_org_unit` 规范 JOIN，别名 `department` | 权限/软删判断仍保留 `e.is_deleted` |
| `server/services/attachmentService.js` | `EMPLOYEE_INDUCTION_SELECT_SQL` 改为规范 JOIN，保持 `id/department/is_deleted` 别名输出 | 入职附件授权不降低断言 |
| `server/scripts/r04-legacy-migration.cjs` | 员工导入迁移查询改为规范 JOIN | 历史员工迁移仍以 `employee_code` 定位 |
| `server/db/audit/t3-schema-compat-audit.json` | 按候选代码重新生成 | `employee.department` runtime-static 引用清零；test-only 保留 |
| `server/__tests__/r03-pg/_orgFixture.cjs` | 新增 R03 组织夹具助手 | 造数写 `employee + employee_assignment`，清理先删 assignment 再删 employee |
| R03 11 个测试文件 | 适配新组织模型（含删除旧 `department` 插入、正式 hazards/grid 字段、唯一员工约束） | 未降低业务断言；G1–G9 98/98 PASS |
| 附件/活动相关 6 个单元测试 | fake DB SQL 匹配与 T3 审计断言适配新规范查询 | 断言仍验证授权/幂等/员工状态行为；Jest 全量 2850/2850 PASS |

## 4. 为什么不是“给正式库加字段消错”

- 若直接 `ALTER TABLE employee ADD COLUMN department`，会重新引入双写/漂移风险：组织归属将出现 `employee.department` 与 `employee_assignment`/`hse_org_unit` 两份来源，员工历史调岗、岗位关系、组织树权限范围可能失真。
- 仓库已有新组织模型（`mobileV1OpsService`、`hse_org_unit`、`employee_assignment`）且 R03 权限范围/身份推断测试已依赖它；统一沿用它符合“不无依据加字段掩盖组织模型冲突”。
- 未丢失员工历史归属：`employee_assignment` 保留 `start_date/end_date/is_current/is_primary/status` 及历史行；规范查询只读取当前有效主归属，历史数据保留在表中。
- 未修改用户组织权限边界：部门值只用于部门规范化与授权比较，跨组织阻断仍由原权限逻辑决定；未开放 D-1~D-6。

## 5. 兼容性与后续约束

1. 新业务 SQL 禁止直接写 `employee.department`；统一通过组织归属服务/上述规范 JOIN。
2. 历史 `test-only` 契约引用保留，但不再进入 runtime SQL；`r04-t3-schema-compat-audit.unit.test.js` 已更新为验证“runtime 零直接引用 + 规范 JOIN 行号/列精确”。
3. 若后续需要物理冗余部门列，必须走独立设计评审、双写一致性方案与生产灰度，不在本任务范围。
4. 本决策不涉及修改正式库、正式数据或腾讯云配置。

## 6. 验证结论

- 空白隔离库 `test_hse_final_blank_02`：`employee` 无 `department`；`employee_assignment`/`hse_org_unit` 存在且字段完整。
- R03 PG 9 组 98 用例全部 PASS（含组织/岗位、附件授权、跨组织范围、审计、Outbox）。
- Jest 全量单元测试 172 suites / 2850 tests 全部 PASS。
- 结论：**B1 数据模型冲突已按新组织模型统一，未通过加字段掩盖。**
