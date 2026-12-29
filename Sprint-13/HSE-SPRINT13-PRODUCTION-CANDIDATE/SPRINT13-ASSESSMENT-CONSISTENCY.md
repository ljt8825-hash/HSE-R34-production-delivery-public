# SPRINT13-WP-C · 三违自动考核数据一致性报告（CONSISTENCY）

> 任务：HSE-SPRINT13-WP-C-ASSESSMENT（三违自动考核数据一致性攻坚）
> 基线：`integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`）
> 隔离库：`127.0.0.1:55432 / test_hse_sprint13_assess`（PG17，postgres/trust）；Express 冒烟端口 15832（收尾已停服、端口已释放）。
> 状态词表：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED / EXTERNAL_APPROVAL_REQUIRED。
> **总体状态：PASS_WITH_GAPS** —— DB 业务唯一约束、事件状态机/补偿、定向单测与隔离库在线实测（幂等/并发/撤销/拒绝/关闭恢复/上限钳制/补偿重放/API 回读）已落地并通过；残留「扣分已提交、快照未刷新」非单事务窗口与经理岗台账缺失为已知 Gap / 外部阻断。

---

## 1. 背景与基线缺口（来自 Sprint-12 WP-C 实测，只读参考）

- Sprint-12 报告 §8 / D7：`hse_assessment_deduction` 仅有主键与普通索引，**无业务唯一 DB 约束**；防重复扣分依赖引擎「存在性预检 + 事件日志唯一键」。两个并发消费同一新事件时，预检 SELECT 与 INSERT 之间存在竞态窗口，缺 DB 唯一兜底。
- Sprint-12 另记录：扣分提交与快照刷新**非单事务**，存在「扣分已提交、快照未刷新」窗口；经理岗重算 `driver_three_violation / driver_monthly` 权威台账表缺失（EXTERNAL_BLOCKED）。
- 本线不改动 WP-B 已归属的 Sprint-12 01/02 迁移文件；新候选迁移独立命名、配对 rollback，需 WP-B 并入（EXTERNAL_APPROVAL_REQUIRED）。

### 1.1 基线与交接说明

- 任务要求先读 `F:\hse-sprint13\evidence\wp-b-migration\HANDOFF-S13.txt` 并应用 WP-B 修订迁移；该文件在隔离环境中**不存在**（WP-B 尚未产出 Sprint-13 修订交接）。本线改用 Sprint-12 v2 dump `F:\hse-sprint12\evidence\wp-b-migration\test_hse_sprint12_mig_v2_after.dump` 恢复隔离库（176 张 public 表，已含 WP-B 01/02 链），再在其上应用本线候选迁移。
- 恢复后回读：`hse_assessment_deduction / event_log / target / score / cycle` 初始均 0 行；`users` 3、`v_employee_org_full` 2、`violation_records` 1、`hse_assessment_rule` 12、`category_limit` 0。

## 2. 约束设计（基于实际表结构选定唯一键）

### 2.1 表结构实测要点

- `hse_assessment_deduction.source_id` 为 `bigint`（可空）。表列全集：`id, score_id, target_id, cycle_id, metric_id, metric_code, deduction_item, deduction_type, deduction_source, source_table, source_id, source_detail, suggested_score, confirmed_score, current_version, review_status, review_id, violation_level, violation_date, violator_id, violator_name, is_transmission, remark, is_deleted, created_at, updated_at`（无 `employee_id` 列；归属身份取 `source_detail->>'employeeId'`，人员列 `violator_id/violator_name`）。
- 两类幂等口径（与 `ruleEngine/deductionWriter.js` 查找口径一一对应）：
  - **事件模式**（`source_id` 非空，一条源记录 = 一条扣分）：违规记录 / 事故否决 / 未整改三违等。
  - **月度模式**（`source_id` 为空，幂等键在 `source_detail->>'deductKey'`）：网格缺巡月度 / 培训台账月度 / 三违 Excel 月度 / 安全文化月度 / 台账抽查 / 驾驶员月度等。
- `source_detail->>'kind'` 区分同表内不同扣分类别；月度模式 `deductKey` 由适配器构造（含 cycleId + employeeId 身份）。

### 2.2 唯一键（部分唯一索引，仅约束生效行）

**事件模式** `uq_deduction_event_bizkey`

```
(cycle_id, target_id, deduction_source, source_table, source_id,
 source_detail->>'kind')
WHERE is_deleted = FALSE AND source_id IS NOT NULL
```

**月度模式** `uq_deduction_monthly_bizkey`

```
(cycle_id, target_id, deduction_source, source_table,
 source_detail->>'kind', source_detail->>'deductKey')
WHERE is_deleted = FALSE AND source_id IS NULL
```

### 2.3 选型理由与边界

- 两段拆分是因为 `source_id` 可空：普通唯一索引对 NULL 视为互不相同，月度模式不能把 `source_id` 入键；其身份键改用 `source_detail->>'deductKey'`。
- 部分索引 `WHERE is_deleted = FALSE`：软删历史行不参与唯一约束；复活走 `UPDATE` 复用原行（`is_deleted=FALSE`、重置 `review_status=pending`、清空 `confirmed_score`），不会与新 INSERT 冲突。
- 传导行与本人行同表：`target_id` 入键，传导对象不同即不同行；`is_transmission` 仅作追溯标识，不进唯一键。
- 索引不含 `metric_code`：同一源记录在同一周期/对象/类别下仅一条生效扣分；若未来出现「同记录多指标」需同键共存，再按业务口径扩键。

### 2.4 与既有引擎预检的关系（纵深防御）

- 预检 SELECT 仍用于命中既有行做 `revived / updated / noop / locked` 收敛；DB 唯一索引作为最后兜底：并发竞态下第二条 INSERT 被 23505 拦截，writer 回查既有行按幂等口径收敛（不再向调用方抛 500）。
- 人工锁定行（`review_status ∈ approved/adjusted`）不被自动扫描覆盖/软删。

## 3. 候选迁移文件（WP-B 待并入，EXTERNAL_APPROVAL_REQUIRED）

| 文件 | 作用 |
|---|---|
| `server/sql/pending-approval/20261229_sprint13_assessment_deduction_dedup.sql` | 补齐事件日志可观测列（`retry_count/next_retry_at/last_retry_at`）+ 重复生效行预检 + 两段业务唯一索引 |
| `server/sql/pending-approval/rollback/20261229_sprint13_assessment_deduction_dedup_rollback.sql` | 逆序 DROP 两段唯一索引，移除三列 |

- 幂等：`CREATE INDEX IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` / 存在性 DO 块，可重复执行。
- 事务：单事务；预检发现既有重复生效行即整体 `RAISE EXCEPTION` 回滚，不产生半套结构。
- 不触碰 BASE 身份表 `users / employee` 主键、唯一约束、权限或 RLS；不回填业务扣分/分数；不删历史数据。
- 隔离库应用后回读：两段索引 `uq_deduction_event_bizkey / uq_deduction_monthly_bizkey` 存在，三列存在（见 `baseline-and-schema-fingerprint.md` 与日志 `fp-s12up.txt`）。

### 3.1 迁移策略（旧数据 / 重复数据对建约束的影响）

1. **预检先行**：迁移事务内先按两段业务键 `GROUP BY ... HAVING count(*)>1` 扫描生效重复行；存在任一重复组即 RAISE，中止建索引。
2. **历史重复处置（生产执行前）**：先冻结自动扫描 → 对既有重复生效行做归档/合并（保留一条生效，其余软删并留审计）→ 重跑预检归零 → 再建索引。
3. **空库/脚手架（本隔离库）**：基线 0 生效扣分，预检 0 组，索引直接建成。
4. **回滚**：drop 两段索引即可；回滚后并发去重回到引擎预检 + 事件日志唯一键口径（Sprint-12 现状）。
5. 注入历史重复行 → 建索引被预检/索引拒绝的阻断路径未在线演练（见 §6 C5，NOT_RUN）。

## 4. 事务边界分析（事件日志 ↔ 扣分写入 ↔ 快照刷新）

### 4.1 当前执行链路（规则引擎单链）

1. 业务路由 `publish(type, payload)` → `consume` 登记事件日志（`status=pending`）。
2. 分发 `dispatch`：规则引擎 `runCycleAdapters` 按适配器扫描本期有效集 → 产出扣分/撤销意图。
3. `deductionWriter.upsert` 幂等写入/复活/更新扣分明细；`recalculateTarget` 刷新对象周期评分快照。
4. 成功回写事件 `applied`；失败回写 `failed` 并累加 `retry_count`、写退避时间。

### 4.2 单事务可行性结论（本线实测代码口径）

- **未合并为单事务**：扣分行写入、对象快照重算、事件日志状态回写当前分属独立 DB 操作；引擎/适配器内部多处直接持有 `pool`，未透传共享事务客户端。完整单事务改造需把执行器 `executor` 沿适配器→writer→重算链路贯穿，属较大重构，本线不在本轮强行合并。
- **实测残留窗口**：经理岗路径在线探针中，扣分行（`target_id=2, source_id=6`）已落库，但对象快照重算因缺台账表失败、`score_auto` 为 null（见 §6 F 路径）；这正是「扣分已提交、快照未刷新」窗口的在线复现，需靠补偿重放 / 全量对象重算收敛。
- **补偿/可观测（本线落地）**：
  - 事件状态机：`pending / applied / failed`；新增 `retry_count`、`next_retry_at`、`last_retry_at`。
  - 登记失败（DB 不可用等非唯一键冲突）**fail-closed**：不再静默降级为「未登记处理」，直接抛出，避免不可观测的半套扣分（单测覆盖：非 23505 错误直接上抛）。
  - 补偿入口 `retryPendingEvents({limit, maxRetries})`：捞取 `failed/pending` 且退避窗口到期、未超重试上限的事件，幂等重放；`listEvents({status})` 提供只读回读。
  - 调度器每日校验改为调用 `retryPendingEvents` 重放失败/卡住事件；重复重放由 writer 幂等收口，不产生重复扣分。

### 4.3 代码落点（本线修改，分支 `sprint13/wp-c-assessment`）

- `server/services/ruleEngine/deductionWriter.js`：抽出 `applyExisting`；INSERT 捕获 23505 → 回查既有行幂等收敛；锁定判断先于 score 记录确保；非唯一键错误（如连接断开）直接上抛。
- `server/services/assessmentScoringEngine.js`：`addAutoDeduction` INSERT 捕获 23505 → 视为已存在返回 `null`。
- `server/services/assessmentEventService.js`：状态机 `pending/applied/failed`、`processEventRow`、`retryPendingEvents`、`listEvents`、登记 fail-closed。
- `server/services/assessmentScheduler.js`：补偿重放改走 `retryPendingEvents`。

## 5. 规则引擎真实产生扣分（未手工冒充）

- 扣分仅由规则引擎适配器扫描有效集后经 `deductionWriter` 写入；本线未提供任何手工 INSERT 扣分的通道或探针。种子夹具只补考核配置/名册/登录账号/违规记录夹具（`seed-fixture-sprint13-assess.sql`），扣分行一律由规则引擎产生。
- 经理岗 `driver_three_violation / driver_monthly` 权威台账表在基线库缺失，相关路径 **EXTERNAL_BLOCKED**，不造表。

## 6. 逐项状态表（隔离库在线实测）

| # | 项目 | 状态 | 说明 / 证据 |
|---|---|---|---|
| C1 | 事件模式业务唯一索引设计 | PASS | 两段部分唯一索引，键口径对齐 writer 查找（§2.2）；隔离库已建成并回读 |
| C2 | 月度模式业务唯一索引设计 | PASS | `deductKey` 入键，`source_id IS NULL` 谓词（§2.2）；隔离库已建成并回读 |
| C3 | 候选迁移 + 配对 rollback | PASS_WITH_GAPS | 文件落盘、幂等、单事务预检；生产历史重复处置未在线演练（§3.1） |
| C4 | 隔离库建约束（空基线） | PASS | 176 表、0 生效扣分；索引/列回读存在（`baseline-and-schema-fingerprint.md`） |
| C5 | 历史重复行阻断预检 | NOT_RUN | 预检 SQL 已写；注入重复行→建索引被拒的路径未在线实测 |
| C6 | 扣分/快照单事务合并 | NOT_RUN | 残留窗口在线复现（经理行已落、快照 null）；补偿收敛方案已落地代码，未做事务贯穿重构 |
| C7 | 事件状态机 + 补偿入口 | PASS_WITH_GAPS | 代码 + 7 例状态机/补偿单测通过；在线 pending 重放收敛已实测（`probe-compensation.log`）；真实 PG 进程中断 mid-flight 未在线演练 |
| C8 | 经理岗 driver 台账路径 | EXTERNAL_BLOCKED | `driver_three_violation / driver_monthly` 等权威表不存在，不造表（§6 F 路径错误实测） |
| C9 | 定向单元回归 | PASS | 4 个考核相关套件 79 用例通过（`jest-wp-c.log`：eventService / deductionWriter / categoryCap / engine） |

## 7. 阻断与待办

- **外部阻断（EXTERNAL_BLOCKED）**：经理岗重算依赖 `driver_three_violation / driver_monthly`（另有 `hse_violator_name_resolution / hse_sanwei_excel / hse_safety_culture_monthly`）权威台账定义；基线库不存在，本线不代为造表，需独立需求来源确认表结构与口径。
- **Gap（PASS_WITH_GAPS）**：扣分写入与快照刷新尚未单事务；进程中断/DB 断连导致「扣分已提交、快照未刷新」时，依赖事件补偿重放 + 每日全量对象重算收敛。事务贯穿改造留待后续。
- 候选迁移需 WP-B 并入有序候选链后方可在生产执行（EXTERNAL_APPROVAL_REQUIRED）。
- 代码与迁移改动保留在 worktree `F:\hse-sprint13\worktrees\wp-c-assessment`，分支 `sprint13/wp-c-assessment`，未 push、未上传。
