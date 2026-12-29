# Sprint-13 WP-B 回滚审计与不可逆点报告

| 项 | 内容 |
| --- | --- |
| 范围 | Sprint-12 遗留候选链 01/02 及 rollback 两个 down 脚本 |
| 回滚顺序 | 先 down02（`..._02_assessment_tables_rollback.sql`），再 down01（`..._schema_drift_rollback.sql`） |
| 隔离实测 | `test_hse_sprint13_mig`（往返）、`test_hse_sprint13_inject_null`、`test_hse_sprint13_inject_txn` |
| Commit | 分支 `sprint13/wp-b-migration`，SHA `9bef1450ab607f140bbe1e525b06bfca901eb770`，parent `eca87301414c00f6e30d76e86b2df281ac950972`，未 push；更新时间 2026-12-29（UTC+8） |
| 指纹 | up01 8504 B `AB848CA6BEEE454197FD2412CCDAE790B59DB8603BB7C0479F789251AA9AEB90`；up02 6937 B `D929E7C5C9DA051A262DE6C9AD5EBF6045430CCD12171EE6BEBA3439DDFFC05F`；down02 2126 B `14FBE108C3270A9D5DFEE555E99BF174A1A824E873F85BAE7C58843954847713`；down01 3464 B `C661C87F99BE7B49EB9707E453902763161E6562681648AA4FC395E534507BED`；断言脚本 20766 B `E4003291F3B716B9A93BC3737836045048C971BC18DD1844451554101A3CB553` |
| 总状态 | **PASS_WITH_GAPS**（隔离库回滚可还原基线；不可逆点与数据保护口径如下；生产执行须独立审批 + 备份） |

## 1. 逐对象 up / down 审计

| 对象 | up 行为 | down 行为 | 是否可逆（结构） | 数据影响 |
| --- | --- | --- | --- | --- |
| `menus.is_deleted` | 新增 `BOOLEAN NOT NULL DEFAULT FALSE` | 删列 | 可逆（结构） | 列内软删除标志丢失；隔离库无该列历史值 |
| `employee.employment_relation` | 新增 `VARCHAR(50)` 可空 | 删列 | 可逆（结构） | 用工关系值丢失 |
| `employee.leave_date` | 新增 `DATE` 可空 | 删列 | 可逆（结构） | 离职日期丢失 |
| `category_limit.target_role` | 新增 `VARCHAR(20) NOT NULL DEFAULT 'manager'`，回填历史行 `manager`/归一非法值 | 删列 | 可逆（结构） | 目标岗位套分信息丢失；回填值不可由 down 复原 |
| `category_limit` 唯一约束 | 删 `uq_category_limit`（及历史名 `hse_assessment_category_limit_category_key` 防御性判断），建复合唯一索引 `(category, target_role)` | 删复合索引，恢复 `uq_category_limit UNIQUE (category)`，再删 `target_role` | 可逆（结构，已核验同名约束与定义还原） | 无业务数据变更 |
| `score.metric_id` | `DROP NOT NULL` | `SET NOT NULL` | 条件可逆 | 存在 NULL 行时 down 失败并回滚（见 §3） |
| `hse_assessment_event_log` | 建表 + 约束 + 3 索引 + 禁删触发器 + 函数 | 触发器→表→函数删除 | 可逆（结构） | 事件幂等登记记录随之丢失；禁删触发器阻止人工 DELETE |
| `hse_assessment_metric_rule` | 建表 + 4 索引 + updated_at 触发器 | 触发器→表删除（索引随表删除） | 可逆（结构） | 规则层权重/豁免记录丢失；脚手架起步为空表 |
| `hse_sanwei_score_monthly` | 建表 + 唯一约束 | 表删除（索引随表删除） | 可逆（结构） | 月度台账分数丢失；权威扣分明细仍在 `hse_assessment_deduction` |
| `category_limit` 运行期列 | 新增 `deduct_target/sort_order/rule_count/rule_names/rule_items` | down02 删 5 列 | 可逆（结构） | 展示/排序缓存值丢失，回到缺省口径 |
| `set_updated_at()` | 缺失时补建；存在则保留 | down02 不删除（共享函数） | 共享对象，不随本链回退 | 无 |

## 2. 事务与半套结构审计

- 每个 up/down 文件为单事务（`BEGIN … COMMIT`）；结构变更在同一事务内提交。
- 隔离库实测：事务中任一语句失败，PG 中止事务并整体回滚，未留下部分对象（见 §3 两类失败注入）。
- 应用命令强制 `ON_ERROR_STOP=1`，脚本内部 DO 块仅做存在性判断，不吞 SQL 错误。
- down01 内顺序：event_log 触发器/表/函数 → score `SET NOT NULL` → category_limit 复合索引/约束/列 → employee 列 → menus 列。`SET NOT NULL` 位于 event_log 删除之后；一旦该语句失败，同事务前序删除一并回滚（已在注入库验证 event_log 仍存在）。

## 3. 失败条件与回滚行为（实测）

### 3.1 down01 遇 NULL 行（`score.metric_id`）

- 前置：up 后向 `hse_assessment_score` 插入 `metric_id IS NULL` 的探测行（`metric_code='NULL_PROBE'`）。
- 执行：先 down02（成功），再 down01。
- 结果：`exit=3`，`ERROR: column "metric_id" of relation "hse_assessment_score" contains null values`，指向 `ALTER TABLE ... SET NOT NULL`。
- 回滚核验：失败后快照与 down02 结束快照比对 **0 差异**；`event_log` 仍在、`metric_id` 仍可空（YES）、`target_role` 仍在。无半套结构。
- 处理口径：生产回滚前若存在 NULL 快照行，必须先归档/清除这些行，或保留该列可空状态不回滚此步；不得在未处理 NULL 行时强行 down01。

### 3.2 事务内注入错误（RAISE）

- 在事务内先 `ALTER` 两张表加探测列，随后 `RAISE EXCEPTION`。
- 结果：`exit=3`，事务整体回滚；探测列残留计数 0。
- 结论：迁移事务模型在注入错误时可靠回滚，不产生半套结构。

## 4. 不可逆点与数据保护要求（生产回滚前置）

> 以下为结构不可逆 / 数据丢失口径；隔离验证无业务数据，生产环境禁止在未备份前执行 down。

1. **备份前置**
   - down 前对涉及表做一致性备份（`pg_dump -Fc` 单表或整库），留存基线快照与行数指纹。
   - 备份覆盖：`menus`、`employee`、`hse_assessment_category_limit`、`hse_assessment_score`、`hse_assessment_event_log`、`hse_assessment_metric_rule`、`hse_sanwei_score_monthly`。
2. **删列数据丢失**
   - 删除 `employment_relation / leave_date / is_deleted / target_role` 及 category_limit 5 个运行期列后，列内值不可由 down 复原；需要留存时先 `COPY ... TO CSV` 归档。
   - `target_role` up 时回填历史行 `manager`，down 不回填；回退后如需恢复岗位套分，须重新由权威源生成。
3. **删表数据丢失**
   - `hse_assessment_event_log`：事件幂等去重记录删除后不可追溯；若生产已累积事件记录，先整表导出归档。
   - `hse_assessment_metric_rule`：规则层批量权重/豁免记录删除；先导出归档。
   - `hse_sanwei_score_monthly`：月度台账分数删除；权威扣分明细以 `hse_assessment_deduction` 为准，回滚不影响明细层。
4. **NULL 行归档（回滚 score.metric_id NOT NULL 前置）**
   - 先识别：`SELECT * FROM hse_assessment_score WHERE metric_id IS NULL;`
   - 归档导出后再决定清除；清除前确认这些 AUTO_TOTAL_SNAPSHOT 聚合快照行无后续消费依赖。
5. **共享函数**
   - `set_updated_at()` 被多张既有表的触发器引用，down02 不删除；本链回退不得误删该共享函数。
6. **禁删触发器**
   - event_log 的 `trg_prevent_event_delete` 仅允许 INSERT/UPDATE；人工物理删除事件记录会被触发器拒绝；归档须经 UPDATE 标记或在备份层处理。

## 5. 与基线的还原一致性结论

- down02 → down01 后，全 schema（表/列/约束/索引/触发器/函数/序列）与基线快照比对：**missing=0，added=0，modified=0**。
- 约束名与定义：基线 `uq_category_limit UNIQUE (category)` 经 down 同名还原；复合唯一索引无残留。
- 基线目标表无外键约束；回退不受外键级联阻断。

## 6. 残留风险与 GAPS

- 隔离库脚手架表 0 行；未在生产规模数据下验证删列/删表的耗时、锁持有与 NULL 归一回填影响。
- 历史名 `hse_assessment_category_limit_category_key` 仅做防御性存在判断；若某历史库该对象是以普通唯一索引而非约束存在，回退需在 DBA 复核后人工清理（本基线未出现该形态）。
- 本链为 pending-approval，未入 `schema_migrations` 账本；回滚剧本须随正式版本号与文件 SHA256 一并冻结。
- 空库正式 bootstrap 为 **EXTERNAL_BLOCKED**（BASE `public.users` / `public.employee` 权威 DDL 未交付），与本回滚审计无关但一并记录在案。

## 7. 回滚执行检查清单（生产工单用）

1. 备份相关表并记录行数/指纹；
2. 识别并归档/清除 `score.metric_id IS NULL` 行；
3. 确认无其他会话占用上述表；
4. 逆序执行 down02 → down01，全程 `ON_ERROR_STOP=1`；
5. 执行后按 §2 结构比对核对：新表删除、新列删除、`uq_category_limit` 还原、`metric_id` 恢复 NOT NULL；
6. 若任一步失败，停止后续步骤，核对事务回滚是否完整，保留现场与错误日志。
