# SPRINT13FIX01 WP-C 迁移链隔离实测记录（命令 / 退出码 / 证据索引）

| 项 | 内容 |
| --- | --- |
| 任务 | HSE-SPRINT13-FIX01-WP-C-MIGRATION |
| 基线 | `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`） |
| 隔离 PG | 127.0.0.1:55432（PG17，user=postgres，trust；二进制 `D:\PostgreSQL\17\bin\`）。未连 5432 / 腾讯云 / 生产。 |
| 测试库（本线自建） | `test_hse_fix01_mig`（主往返，保留作证据）、`test_hse_fix01_comp`（补偿候选链）、`test_hse_fix01_inject`（失败注入）、`test_hse_fix01_base`（基线参照）、`test_hse_fix01_empty`（空库阻断探针） |
| 模板 dump | `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`（166 表 / 553 行） |
| 日期 | 2026-12-30（UTC+8） |

## 1. 基线指纹（基线库快照）

| 指标 | 数量 |
| --- | --- |
| 表 | 166 |
| 列 | 3035 |
| 约束 | 331 |
| 索引 | 866 |
| 触发器 | 16 |
| 函数 | 159 |
| 序列 | 160 |

与 Sprint-13 WP-B 基线指纹一致（166 / 3035 / 331 / 866 / 16 / 159 / 160）。

## 2. 主往返（test_hse_fix01_mig）

### 2.1 命令

```powershell
# 基线恢复
createdb -h 127.0.0.1 -p 55432 -U postgres test_hse_fix01_mig
pg_restore -h 127.0.0.1 -p 55432 -U postgres -d test_hse_fix01_mig --no-owner --no-privileges --exit-on-error `
  F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump

# 往返断言脚本（up01→02→13，幂等 up，down13，幂等 down13，down02→01，重连 up 全链）
$env:NODE_ENV='test'; $env:DB_HOST='127.0.0.1'; $env:DB_PORT='55432'
$env:DB_USER='postgres'; $env:DB_NAME='test_hse_fix01_mig'
node deploy\tests\fix01\fix01-migration-verify.cjs --phase roundtrip `
  --out F:\hse-sprint13-fix01\evidence\wp-c-migration\roundtrip-evidence.json
```

### 2.2 退出码与结果

| 步骤 | 退出码 |
| --- | --- |
| up: 01 sprint12_schema_drift | 0 |
| up: 02 assessment_tables | 0 |
| up: 13 assessment_deduction_dedup | 0 |
| up-idempotent: 01 / 02 / 13 | 0 / 0 / 0 |
| down: 13 dedup_rollback | 0 |
| down-idempotent: 13 dedup_rollback | 0 |
| down: 02 rollback | 0 |
| down: 01 rollback | 0 |
| up-restore: 01 / 02 / 13（重连后） | 0 / 0 / 0 |

脚本总退出码：**0**（`ok=true, problems=0`）。

### 2.3 比对结果（roundtrip-evidence.json）

| 比对 | missing | added | modified | identical |
| --- | --- | --- | --- | --- |
| 幂等重跑 up（afterUp13 vs afterUpIdem） | 0 | 0 | 0 | true |
| down13 后 vs 01/02 后（`down13To0102`） | 0 | 0 | 0 | true |
| down13 二次后 vs 01/02 后（`down13IdempotentIdentical`） | 0 | 0 | 0 | true |
| 全链 down 后 vs 基线（`downToBaseline`） | 0 | 0 | 0 | true |

断言通过项：13 三列类型/非空/默认值、两段唯一索引列序/唯一性/部分谓词、基线 7 个 deduction 普通索引保留、01/02 新表/列/约束/触发器/函数齐全。

## 3. WP-B 补偿候选链（test_hse_fix01_comp，只读引用 wp-b worktree 文件）

### 3.1 命令

```powershell
createdb ... test_hse_fix01_comp; pg_restore ... test_hse_sprint10_e2e.dump
node fix01-migration-verify.cjs --phase snapshot --out comp-baseline.json
# psql -f 01, 02, 13（本分支 pending-approval）
node fix01-migration-verify.cjs --phase snapshot --out comp-after13.json
# psql -f wp-b-assessment .../20261230_fix01_assessment_event_compensation.sql
node fix01-migration-verify.cjs --phase snapshot --out comp-after-comp.json
# 补偿 up 幂等：再次 -f 补偿 up → comp-after-comp-idem.json；compare 基线=comp-after-comp
# 补偿 down：-f 补偿 rollback → comp-after-comp-down.json；compare 基线=comp-after13
# 补偿 down 幂等：再次 -f rollback → comp-after-comp-down-idem.json；compare 基线=comp-after13
```

### 3.2 结果

| 比对 | missing | added | modified | identical | 证据 |
| --- | --- | --- | --- | --- | --- |
| 补偿 up vs 13 后 | 0 | 2（`claimed_at` 列、`idx_assessment_event_claim` 索引） | 0 | true | compare-comp-vs-after13.json |
| 补偿 up 幂等 | 0 | 0 | 0 | true | compare-comp-idem.json |
| 补偿 down vs 13 后 | 0 | 0 | 0 | true | compare-comp-down.json |
| 补偿 down 幂等 | 0 | 0 | 0 | true | compare-comp-down-idem.json |

补偿 up 退出码 0；补偿 down / down 幂等退出码 0。

## 4. 失败注入（test_hse_fix01_inject）

### 4.1 重复生效行 → up13 fail-closed

- 基线恢复 → up01 → up02 → 注入两条同事件业务键生效扣分行（`inject-duplicate-event.sql`）。
- 命令：`psql ... -v ON_ERROR_STOP=1 -f 20261229_sprint13_assessment_deduction_dedup.sql`
- 退出码：**3**；错误：`ERROR: Sprint13 dedup: 事件模式存在 1 组重复生效扣分行，去重后再建唯一索引`。
- 回滚核验：`retry_count/next_retry_at/last_retry_at` 0 残留，`uq_deduction_*` 索引 0 残留，无半套结构。
- 日志：`logs/wp-c-inject-dup.log`。

### 4.2 事务内 RAISE / down01 NULL 行

- 01/02 事务内 RAISE 探针与 down01 NULL 行条件沿用 Sprint-13 WP-B 实测证据（`F:\hse-sprint13\evidence\wp-b-migration\inject-txn-fail.log`、`inject-null-rollback-compare.json`）；本链结构与其一致，未重复造同型探针。

## 5. Jest 单元测试

| 测试 | 命令（server/ 目录） | 结果 | 退出码 |
| --- | --- | --- | --- |
| `services/__tests__/assessmentEventService.unit.test.js` | `npx jest --runTestsByPath services/__tests__/assessmentEventService.unit.test.js --silent` | 7/7 PASS | 0 |
| `__tests__/r04-t3-schema-compat-audit.unit.test.js` | `npx jest --runTestsByPath __tests__/r04-t3-schema-compat-audit.unit.test.js --silent` | 22/22 PASS | 0 |

说明：本轮未改动 server/ 下任何 SQL 或源码，t3 审计 JSON 不重生成；按要求未提交 t3 审计 JSON。t3 测试为 DB-free 静态/单元断言，未连隔离库。

## 6. 正式账本与空库 bootstrap

- **账本隔离**：隔离测试库 `schema_migrations` 行数与基线 dump 一致（7 行），本轮 pending-approval 脚本未追加任何账本记录。
- **空库 bootstrap：EXTERNAL_BLOCKED**。新建空库 `test_hse_fix01_empty`：`public.users`、`public.employee` 均缺失、0 张业务表；正式账本 001 迁移含对 `public.users(id)` / `public.employee(id)` 的外键引用，BASE 权威 DDL 未交付，空库无法 bootstrap。未自造 BASE 表、未声称 bootstrap 通过。

## 7. 证据索引（`F:\hse-sprint13-fix01\evidence\wp-c-migration\`）

| 文件 | 说明 |
| --- | --- |
| `roundtrip-evidence.json` | 主往返全量快照、步骤退出码、down 比对结果（2.9 MB） |
| `comp-baseline.json` / `comp-after13.json` / `comp-after-comp.json` / `comp-after-comp-idem.json` / `comp-after-comp-down.json` / `comp-after-comp-down-idem.json` | 补偿链各阶段结构快照 |
| `compare-after13-vs-baseline.json` | 01/02/13 up 后相对基线的全部 added/missing/modified 清单 |
| `compare-comp-vs-after13.json` / `compare-comp-idem.json` / `compare-comp-down.json` / `compare-comp-down-idem.json` | 补偿链比对结论 |
| `inject-duplicate-event.sql` | 失败注入重复行脚本 |

日志（`F:\hse-sprint13-fix01\logs\`）：`wp-c-roundtrip.log`、`wp-c-inject-dup.log`。

## 8. 提交回执

- 分支 `fix01/wp-c-migration`；commit `4dce28298d8d896fad297ee25c2bc07db24f6299`；parent `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`；tree `5794548cd21cee9f7e41353f33ddb8ba3640bb4b`。
- 1 file changed, 444 insertions：`deploy/tests/fix01/fix01-migration-verify.cjs`；核心链 SQL 未改。未 push、未合并。

## 9. 测试库清理

- 保留：`test_hse_fix01_mig`（主往返证据库，结构处于 up-restore 后状态）。
- 收尾清理：`test_hse_fix01_base`、`test_hse_fix01_comp`、`test_hse_fix01_inject`、`test_hse_fix01_empty` 由本 WP 在交付后 DROP；未触碰其他 WP 的 `test_hse_fix01_*` 库。
- 本 WP 无需长期后台进程；隔离 PG 服务（pid 见环境）保持原样。
