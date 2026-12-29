# Sprint-10 代码修复说明

## 修复统计

提交：`1353ed5d26668764ac5c6f1ac0a938bb7f4fd849`
18 files changed, 249 insertions(+), 49 deletions(-)。

## A1 端口解析与隔离保护

| 入口 | 修复内容 | 验证 |
|---|---|---|
| `server/scripts/run-r03-pg-suite.cjs` | 统一 `resolveTestPort()`，移除 `assertTestPort`/`PG_PORT` 与 `DB_PORT || R03_TEST_PG_PORT` 绕过；`buildEnv` 与连接配置同源 | 定向测试 PASS；全量 Jest PASS |
| `server/__tests__/r03-pg/r04-t5-reconcile-cli.integration.test.js` | CLI `--port` 与直连 Client 均改用 `resolveTestPort()`，不再硬编码 5432/绕过冲突检查 | 定向与全量 Jest PASS |
| `server/scripts/check-t3-schema-status.cjs` | `--port` 必须显式提供，拒绝缺省/5432，`validateStatusOptions` 返回 `INVALID_PORT` | T3 单测 PASS |
| `server/scripts/check-outbox-reconciliation.cjs` | 移除默认 5432；`--port` 必须显式且通过 `resolveTestPort()`；更新测试期望并新增 5432 拒绝用例 | 对账 CLI 单测 PASS |
| `server/scripts/verify-inspection-hazard-concurrency.js` | 在加载 `config/db` 前先 `resolveTestPort()`，新连接使用校验后的端口 | 静态检查 + 全量 Jest PASS |
| `server/scripts/verify-inspection-hazard-persistence.js` | 同上 | 同上 |
| `server/scripts/verify-w5-runtime.js` | 同上 | 同上 |

### 端口入口分类结论

- **已收口为 fail-closed 的测试/验证入口**：`integration-gate.js`、`run-r03-pg-suite.cjs`、`r03-pg` 集成测试、`check-t3-schema-status.cjs`、`check-outbox-reconciliation.cjs`、`verify-inspection-hazard-*`、`verify-w5-runtime.js`。
- **保留生产连接配置回落**：`server/config/db.js`、`server/app.js`、`server/routes/auth.js`、`server/workers/feishuOutboxWorker.js:1678`（生产运行时配置，不是隔离测试工具；按任务要求未全局替换）。
- **历史生产运维/回填脚本**：`backfillEmployeeId.cjs`、`reconcile-grid-level.js`、`_reimport_june.js`、`ai05_*`、`objresp_*` 等仍读取 `DB_PORT || 5432`，属于生产运维工具，本轮不改其连接语义，需上线前单独评审。
- 端口扫描清单见 `evidence/port-entry-scan.txt`（152 条命中含测试/注释/工单号，分类见上文与 `SPRINT10-API-AND-PERMISSION-MATRIX.md`）。

## A2 RBAC 与迁移缺陷

1. `sql/migrate_rbac.sql`：
   - `roles` 表新增 `is_deleted BOOLEAN NOT NULL DEFAULT false`，并对旧库加 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`；
   - 修复 `menus` 种子“菜单管理”行缺少 `'menu'` 类型导致 11 列/10 值失败的问题。
2. `sql/auth_schema.sql`：幂等补齐主体系统使用的 `users.employee_id`、`employee_no`、`is_deleted`、`is_locked`、`failed_attempts`。
3. `server/routes/system-mgmt.js`：新建用户与重置密码写入列由 `password` 改为 `password_hash`，与登录认证一致。
4. 角色边界：合法角色保留 `hse_manager`，未引入 `safety_manager`；`/api/core/users` 对 `hse_manager` 的 403 保留为 `adminOnly` 设计。

## A3 主体业务缺陷修复

1. 新增 `sql/sprint10_hazard_core_columns.sql`：幂等补齐 `hazards.responsible_dept_id`、`hazard_source`、`hazard_record_id`、`inspection_record_id` 及索引；`checker_id/fixer_id` 由既有 `hse_employee_master_v68_extension.sql` 提供，未重复造定义。
2. 新增 `sql/sprint10_sys_operation_log_columns.sql`：幂等补齐 `user_id/username/description/ip_address/user_agent/status_code`，修复隐患状态流转事务写审计失败。
3. 新增 `sql/sprint10_violation_records_source_type.sql`：幂等补齐 `violation_records.source_type`；配合既有考核扣分/规则引擎迁移，三违列表恢复 `code=0`。
4. `server/controllers/violationController.js`：异常分支增加脱敏错误码/消息日志，避免再出现 HTTP 200 `code=-1` 却无可诊断信息。
5. `server/db/audit/t3-schema-compat-audit.json`：按静态审计脚本重新生成，保证 T3 确定性测试通过。

## 未解决主体问题

- `accident_attachments`、`accident_versions` 在仓库中缺少可执行建表 SQL，仅见文档描述；`/api/accidents` 维持 503 `SCHEMA_NOT_READY`，属首批阻断项。
- 移动待办需要真实员工档案绑定数据才能验证业务闭环，本轮仅验证缺列错误已消除（改为 403 `EMPLOYEE_NOT_BOUND` 设计行为）。