# SPRINT09-DEFECTS-AND-FIXES

## 1. 已修复（主体工作线）

### D-09-01 测试/迁移脚本默认回落 5432，隔离目标保护不足

- 影响范围：`server/test/r03PgSetup.js`、`server/db/migrations/run-migrations.cjs`、`server/scripts/run-r03-pg-suite.cjs`、`server/scripts/pg-schema-inventory.cjs`、`server/scripts/r04-legacy-migration.cjs`、`server/test/fix07-statistics-scope-e2e.js`、`server/__tests__/identity-no-name-inference.pg.integration.test.js`、7 个 `r03-pg` 测试文件。
- 修复：
  - `integration-gate.js` 新增 `resolveTestPort`/`assertTestPort`/`isValidTestPort`；
  - 端口必须显式提供 `R03_TEST_PG_PORT` 或 `DB_PORT`，冲突、缺失、非数字、越界或为 5432 一律连接前失败关闭；
  - `checkIntegrationGate` 对显式非法端口拒绝，保留无端口的历史单元测试兼容；
  - 所有指向真实数据库的测试/迁移入口移除硬编码或 `|| 5432` 回落；
  - 测试夹具默认注入 55432 仅用于纯单元测试探针，不连接数据库。
- 未修改双底座 Worker（按边界禁止），Worker 内 `DB_PORT || 5432` 留作外部发布前 Fail-Closed 检查项。
- 验证：新增 `sprint09-test-db-isolation.unit.test.js` 12/12 PASS；全量 Jest 163 suites / 2750 tests PASS。

### D-09-02 T3 静态审计 JSON 与源码漂移

- 修改受治理保护的 r03-pg 测试端口后，`t3-schema-compat-audit.json` 的确定性指纹随之变化。
- 已用 `server/scripts/audit-t3-schema-compat.cjs --out` 重新生成审计文件（3417 occurrences），对应 22/22 测试 PASS。

## 2. 已确认但归属外部 Schema/依赖（本轮不臆造修复）

| 编号 | 现象 | 归属 | 本轮处理 |
|---|---|---|---|
| D-09-03 | `POST /api/hazards` 缺 `hazards.checker_id` 列 | 权威 Schema/迁移缺失 | 列外部依赖 |
| D-09-04 | `/api/accidents` 503 缺 `accident_attachments`、`accident_versions` | 权威 Schema/迁移缺失 | 列外部依赖 |
| D-09-05 | `/api/mobile/v1/todos` 503 缺 `users.employee_id` | 权威 Schema/迁移缺失 | 列外部依赖 |
| D-09-06 | `/api/core/roles` 500 缺 `roles.is_deleted` | 权威 Schema 与代码定义漂移 | 列外部依赖 |
| D-09-07 | `/api/violations` 200 + `code=-1` 缺 `hse_assessment_rule` 等 | 权威 Schema 缺失 + 错误 HTTP 契约待统一 | 登记后上线修复项 |
| D-09-08 | `sys_operation_log` 审计列与旧统一 Schema 不一致 | 权威 Schema 缺失 | 未关闭审计，列外部依赖 |
| D-09-09 | RBAC 迁移种子 `VALUES` 列数不一致 | 现有迁移文件缺陷 | 记录，不自行改写生产迁移 |

## 3. 未修改项

- 未改 `main`、PR #7、Vben 核心、认证/JWT 主体、Worker/Outbox/飞书同步、D 盘小程序。
- 未引入新依赖；未删除历史功能；未降低安全扫描或测试门禁。