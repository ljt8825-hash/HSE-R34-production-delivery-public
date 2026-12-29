# SPRINT13-WP-C · 故障恢复与补偿报告（RECOVERY）

> 任务：HSE-SPRINT13-WP-C-ASSESSMENT
> 基线：`integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`
> 隔离库：`127.0.0.1:55432 / test_hse_sprint13_assess`（PG17，trust）；Express 冒烟端口 15832（收尾已停服、端口已释放）。
> **总体状态：PASS_WITH_GAPS** —— 事件状态机、失败退避、补偿重放入口与只读回读已落地并过定向单测；隔离库在线实测覆盖撤销/复核拒绝/关闭恢复/上限钳制/本人路径/补偿重放/重复事件；进程中断 mid-flight 与 DB 断连在线演练未执行（GAP），经理岗台账路径 EXTERNAL_BLOCKED。

---

## 1. 事件状态机与可观测字段

| 状态 | 含义 | 回写时机 |
|---|---|---|
| `pending` | 已登记、处理中（含中断后卡在处理中的残留行） | INSERT 登记 |
| `applied` | 处理成功：扣分/撤销/快照刷新完成 | 分发成功回写 |
| `failed` | 处理失败，待补偿重放 | 分发失败回写 |

新增列（候选迁移补齐）：`retry_count INT`（已重试次数）、`next_retry_at TIMESTAMPTZ`（下次可补偿时间）、`last_retry_at TIMESTAMPTZ`。

- 退避：首次失败后 `next_retry_at = NOW() + 1min`；`retry_count` 每次失败 +1；`maxRetries` 默认 5，超限不再自动重放（需人工介入）。
- 补偿入口 `retryPendingEvents({ limit, maxRetries })`：捞取 `failed/pending`、退避窗口到期、未超上限的事件，幂等重放；返回 `{ replayed, failures, items }`。
- 只读回读 `listEvents({ status, limit })`：供排障/补偿观测。
- 调度器每日校验改走 `retryPendingEvents` 重放；重放由 writer 幂等收口，不产生重复扣分。

## 2. 故障模式与处理口径（代码层）

| 故障 | 处理 | 最终一致性 |
|---|---|---|
| 进程中断 mid-flight（扣分/快照写到一半被杀） | 事件残留 `pending`；补偿重放扫描到后重跑分发；writer 幂等收口，不重复扣分；每日全量对象重算刷新快照 | 补偿后收敛到期望扣分集合 |
| DB 连接失败（登记阶段） | **fail-closed**：非唯一键冲突的登记失败直接抛出，不再静默降级为「未登记处理」；不产生不可观测的半套扣分 | 事件可被补偿重放；DB 恢复后重试 |
| DB 连接失败（分发/写入阶段） | 事件置 `failed`、记录 `error_message`、累加重试；下一轮补偿重放 | 恢复后幂等补齐 |
| 重复事件 | 事件唯一键 23505 → duplicate-event，不再分发 | 不重复处理 |
| 并发 N 同事件 | 事件唯一键序列化 + 扣分业务唯一索引兜底 | 同业务键仅一条生效扣分 |

> 残留窗口：扣分已提交但快照未刷新的非单事务窗口仍存在；由「事件重放 + 每日全量重算」补偿收敛（详见 CONSISTENCY §4.2）。单事务贯穿改造未在本轮实施。

## 3. 业务路径口径与在线实测（规则引擎真实产生扣分）

探针：`probe-recovery.js`（`probe-compensation.js` 补补偿/幂等）；日志目录 `F:\hse-sprint13\logs\`。种子夹具只补配置/名册/账号/违规记录，扣分行一律由规则引擎产生，无手工 INSERT 扣分。

### 3.1 撤销（revoke）— R5 PASS

- 软删违规记录 `id=2`（`is_deleted=TRUE`）→ 适配器重扫；既有自动扣分中与当前期望集不符的行被软删，随后 `recalculateTarget` 重算。
- 在线回读：`source_id=2` 行 `is_deleted=TRUE`，生效行 1 条；对象 `score_auto` 由 98.00 恢复到 99.00（grade A）。

### 3.2 复核拒绝（rejected）— R6 PASS

- 剩余 `source_id=3` 行置 `review_status='rejected'` → 重算；有效总分口径排除 `rejected` 与软删行。
- 在线回读：对象 `score_auto=100.00`（该 rejected 行不计入有效分）；拒绝行保留留痕，未物理删除。

### 3.3 关闭 / 恢复（reopen / close）— R7 PASS

- 记录 `id=3` 置 `已关闭` → 发布 `VIOLATION_CLOSED`（事件日志 `applied`）；再回到 `待处理` → 发布 `VIOLATION_CREATED`（事件日志 `applied`）。
- 在线回读：重扫后 `source_id=3` 行仍为生效 `pending`；两条事件状态均 `applied`，`retry_count=0`。

### 3.4 考核类别上限（category_limit 钳制）— R8 PASS_WITH_GAPS

- 上限夹具：三违管理 manager 套（岗位解析：保洁员/经理均归 manager 套）；探针下调 `max_deduct=1`，新增第二条违规 `V4(source_id=5)`。
- 在线回读：钳制后生效 pending 仅 1 条；被钳为 0 的 V4 **不落生效行**（capped-out 走撤销/不插入口径）。
- GAP：capped-out 行无生效实体可回读 `cappedScore`；`cappedScore/cappedOut` 仅对已落库行写入 `source_detail`。钳制算法由 `categoryCap` 单测覆盖（allowed=max(0,cap−other)，cappedScore=min(raw,allowed)）。

### 3.5 岗位路径

- **工人/本人路径 — R9 PASS**：被检查人 E001（保洁员，目标对象）两条违规各落 1 分；非考核对象 E002 记录被跳过（`not-assessment-target`，未产生扣分）。
- **经理/驾驶员岗位路径 — R10 EXTERNAL_BLOCKED**：违规挂经理 E003（`employee_id=5`），扣分行 `target_id=2, source_id=6` 已由规则引擎落库；但对象快照重算失败，日志：`relation "driver_three_violation" does not exist`，经理 `score_auto/score_total/grade` 为 null。
  - 缺失权威台账表（不造表）：`driver_three_violation`、`driver_monthly`，另见 `hse_violator_name_resolution`、`hse_sanwei_excel`、`hse_safety_culture_monthly`。
  - 该缺口需权威表结构/口径来源后再测；本线不代为造表、不计 PASS。

### 3.6 事件补偿重放与只读回读 — R11 PASS

- 模拟进程中断卡在处理中：插入 `pending` 残留事件 `VIOLATION_CREATED:999999`（无对应记录）；`retryPendingEvents` 重放 → 置 `applied`，`failures=0`，生效扣分 2→2 无重复。
- 重复事件：`VIOLATION_CREATED:2` 第二次消费返回 `duplicate-event`，不新增扣分。
- `listEvents({status:'applied'})` 只读回读 4 条 applied 事件，可供排障/补偿观测。

## 4. 逐项状态表

| # | 项目 | 状态 | 说明 / 证据 |
|---|---|---|---|
| R1 | 进程中断后重启/重试一致 | NOT_RUN | 状态机 + 补偿代码、7 例单测就位；真实 PG 杀进程→重启→补偿重放未在线演练 |
| R2 | DB 连接失败 fail-closed 与恢复 | NOT_RUN | 登记失败 fail-closed 抛错（单测覆盖非 23505 上抛）；断连恢复后补偿重放路径未在线演练（隔离 PG 不可停机） |
| R3 | 重复事件幂等 | PASS | 在线第二次消费 `duplicate-event`，不新增扣分（`probe-compensation.log` §1） |
| R4 | 并发 N 并行最终一致 | PASS | 两层唯一兜底；N=10 并行后生效 2 行、无重复键（见 CONCURRENCY §3） |
| R5 | 扣分撤销 revoke | PASS | 软删记录 → 旧行软删、快照 98→99 恢复（`probe-recovery.log` §C） |
| R6 | 复核拒绝 rejected | PASS | rejected 不计入有效总分，`score_auto=100`（§D） |
| R7 | 关闭/恢复 reopen-close | PASS | CLOSED / reopen CREATED 事件均 applied，source3 保持生效（§B） |
| R8 | 类别上限触顶钳制 | PASS_WITH_GAPS | cap=1 第二条被钳为 0、不落生效行；capped-out 无实体可回读（§3.4 GAP） |
| R9 | 工人/本人路径 | PASS | E001 本人扣分落库；非考核对象 E002 跳过 |
| R10 | 经理/驾驶员岗位路径 | EXTERNAL_BLOCKED | `driver_three_violation / driver_monthly` 权威表缺失；扣分行已落、快照 null，不造表 |
| R11 | 事件补偿入口 + 只读回读 | PASS | pending 残留重放收敛 applied、无重复；`listEvents` 回读可用 |

## 5. 阻断与待办

- **外部阻断（EXTERNAL_BLOCKED）**：经理岗重算台账表 `driver_three_violation / driver_monthly` 等权威定义缺失；需独立需求来源确认表结构与口径后补测，本线不代为造表。
- **未在线演练（NOT_RUN）**：进程中断 mid-flight 重启补偿、DB 断连 fail-closed 与恢复；代码与单测已就位，待具备可停机隔离环境后补探针，回读 `hse_assessment_deduction / hse_assessment_score / hse_assessment_event_log` 关键字段。
- **Gap**：扣分写入与快照刷新尚未单事务；经理路径已出现「扣分行已落、快照 null」在线实例，靠补偿重放/全量重算收敛。事务贯穿改造留待后续。
- 代码与迁移改动保留在 worktree `F:\hse-sprint13\worktrees\wp-c-assessment`，分支 `sprint13/wp-c-assessment`，未 push、未上传。候选迁移需 WP-B 并入有序候选链后方可生产执行。
