# 04. 真实隔离 PostgreSQL 专项测试报告

## 1. 测试环境

- PostgreSQL 17.10，`127.0.0.1:55433`，用户 `postgres`，隔离测试库：
  - `test_hse_fix06_acc01_func`：克隆旧库后删除 `hazard_versions`，由迁移 011 新建；功能测试库。
  - `test_hse_fix06_acc01_missing`：删除 `hazard_versions` 且未应用 011；缺表 fail-closed 测试。
  - `test_hse_fix06_acc01_bad`：表缺少 `changed_by` 列；结构不兼容 fail-closed 测试。
- 执行入口：`server/scripts/fix06-acceptance01-pg-verify.cjs`（候选分支内）。
- 原始日志：`logs/pg-verify.log`
- 结构化结果：`evidence/pg-functional-results.json`
- 退出码：`0`

## 2. 功能与故障场景检查（14/14 PASS）

| # | 检查项 | 结果 | 关键证据 |
|---|---|---|---|
| 1 | 隐患提交成功 | PASS | 返回新隐患 id |
| 2 | 提交产生审计版本 `1.0` | PASS | `change_type=mobile_hazard_submit`，sys 日志 1 条 |
| 3 | 指派产生新版本 `1.1` | PASS | 版本 `1.0,1.1`，`mobile_hazard_assign` |
| 4 | 整改产生新版本 `1.2` | PASS | 版本 `1.0..1.2`，`mobile_hazard_rectify` |
| 5 | 复核通过产生新版本 `1.3` | PASS | `mobile_hazard_review_pass` |
| 6 | 复核退回产生新版本 `1.3` | PASS | `mobile_hazard_review_reject` |
| 7 | 同一隐患连续变更严格递增 | PASS | `1.0..1.5`（退回后再次整改、复核通过） |
| 8 | 审计写入失败时业务/Outbox/日志一起回滚 | PASS | 触发器模拟 `hazard_versions` 插入失败；状态仍 `discovered`，指派人为空，Outbox 仍 1 条，版本仍仅 `1.0`，指派日志 0 条 |
| 9 | 并发版本分配无重复 | PASS | 8 个事务并发写入得到 `1.1..1.8`，总计 `1.0..1.8` 无重复 |
| 10 | 并发同一隐患指派仅一个成功且版本不重复 | PASS | 1 成功 + 1 个 HTTP 409 `INVALID_STATE`，版本 `1.0,1.1` |
| 11 | 缺表库确认表不存在 | PASS | `to_regclass=null` |
| 12 | 缺表时明确 fail-closed | PASS | 抛 `42P01`，业务隐患行 0、Outbox 0 |
| 13 | 不兼容库确认缺列 | PASS | `changed_by` 列数 0 |
| 14 | 结构不兼容时明确 fail-closed | PASS | 抛 `42703`（缺 `changed_by`），业务隐患行 0 |

脚本输出摘要：`SUMMARY allPass=true checks=14`，退出码 `0`。

## 3. 必要单元测试

按任务要求未执行无关全量测试，仅运行与本次改动直接相关的单元测试：

| 测试文件 | 结果 | 日志 |
|---|---|---|
| `fix06-acceptance01-hazard-version-store.unit.test.js` | PASS | `logs/unit-targeted.log` |
| `fix09-hazard-safe-closure.unit.test.js` | PASS | 同上 |
| `hazardTransitionAudit.unit.test.js` | PASS | 同上 |
| `r04-t0b-pkg4-authz-and-routes.unit.test.js` | PASS | 同上 |
| `fix05-mobile-outbox-fail-closed.unit.test.js` | PASS | 同上 |
| `r04-t3-schema-compat-audit.unit.test.js` | PASS | `logs/unit-schema-compat.log` |
| `wps-reverse-write-hard-ban.unit.test.js` | PASS | 同上 |

- 定向单元测试合计：**5 suites / 79 tests passed**（`logs/unit-targeted.log`）
- 静态审计/硬禁写联动测试：**2 suites / 67 tests passed**（`logs/unit-schema-compat.log`）
- 新增迁移/脚本与代码行号变化导致 `t3-schema-compat-audit.json` 快照需按仓库规则重新生成；已用 `server/scripts/audit-t3-schema-compat.cjs --out ...` 重生成后全部通过（`logs/regenerate-t3-schema-compat-audit.log`）。
- 测试运行产生的无关文档 side-effect 文件（`docs/.../fix09-unit-evidence.json`）已还原，未进入候选提交。

## 4. 未执行项说明

- 未执行全量 Jest / 全部集成测试（任务明确不重复全量测试）。
- 未连接生产 PostgreSQL，未执行生产迁移；相关状态为 `EXTERNAL_BLOCKED` / `NOT_RUN`。
