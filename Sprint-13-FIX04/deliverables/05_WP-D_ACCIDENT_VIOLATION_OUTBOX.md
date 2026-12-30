# 05 WP-D 事故、三违与 Outbox 后续契约（P1_DEFERRED）

> 结论：事故、三违继续以 PostgreSQL 为正式存储，并保留业务表/审计链；**不新增事故/三违飞书 Outbox 映射**。当前无真实飞书表字段契约，错误映射会污染业务数据，故标记 **P1_DEFERRED**。本轮未改事故/三违同步逻辑，不影响其 PG 事务与接口验收。

## 1. 事故、三违正式 PG 表结构（隔离库只读核对）

证据：`evidence/accident-violation-schema-summary.txt`。

- 事故主表 `public.accidents`：`id, accident_date, year, month, township, location, involved_vehicle, vehicle_id, involved_person, personnel_id, accident_type, accident_category, accident_nature, accident_nature_level3, responsibility, responsibility_level, level, description, cause_analysis, loss_amount, compensation, status, handler, handler_id, close_date, remark, reporter_id, investigator, investigation_process, accident_no, involved_person_role, responsibility_team_id, responsibility_team, party_dept, party_dept_id, party_supervisor, party_supervisor_id, report_group, rectification_deadline_days, related_hazard_id, related_emergency_id, casualties, injuries, created_at, updated_at, is_deleted` 等；
- 事故附属：`accident_investigations`（调查过程/发现/结论）、`accident_persons`（伤亡人员）、`accident_rectifications`（整改/提交/验证）、`accident_attachments`、`accident_versions`（版本快照）；
- 三违主表 `public.violation_records`：`id, no, violation_type, violation_level, risk_level, description, location, violation_date, occur_time, violator_name, violator_id, inspector_name/id, handler_name/id, punisher_name/id, punishment_type, punishment_amount, rectification, rectification_time, review_result, review_time, need_retraining, training_plan_id, status, remark, source_type, area_team, upload_time, grid_level, position, violator_gender/age, vehicle_type_or_cleaner, report_status, image_content, violation_behavior, violation_type_result, need_rectification, rectification_executor, rectification_photos, schematic_diagram, nickname, mark, is_supplementary, violator_id_card, check_source, is_deleted, created_at, updated_at`。

## 2. 现有 Outbox / Worker 能力

- `pg_sync_outbox.aggregate_type` CHECK 仅支持 `patrol / activity / hazard / induction_ledger`；`external_record_map.biz_type` 同样限定这四类（`server/db/migrations/001_r03_core_tables.sql`、`schema-contract.json`）；
- `AGGREGATE_TABLE_MAP` 仅映射：`patrol -> grid_inspection_records`、`activity -> training_activity_records`、`hazard -> hazards`、`induction_ledger -> employee_induction_records`；
- Worker `feishuOutboxWorker.js` 的目标解析、领取 SQL、载荷构建、对账/重放服务均按四类聚合硬编码；`FEISHU_OUTBOX_TARGET_MAP` 只提供 `appToken/tableId`，不能扩展字段语义；
- 旧 H5 环境文件仅有 `FS_HAZARD_TABLE_ID / FS_PATROL_PRODUCTION_TABLE_ID / FS_LEDGER_TABLE_ID / FS_IDENTITY_TABLE_ID / FS_ROSTER_TABLE_ID`，没有任何事故/三违飞书表 ID；旧 H5 亦无事故事务同步路由；
- 因此当前若强行为事故/三违写 Outbox：会被表 CHECK 约束拒绝或进入无目标映射死信，无法保证成功，违反“不为同步错误映射字段”。

## 3. 未来扩展契约（设计，不实施）

如项目负责人后续提供真实飞书表与字段清单，按以下步骤扩展（全部需评审+迁移+隔离验证）：

1. **DDL 批准**：扩展 `pg_sync_outbox.aggregate_type` 与 `external_record_map.biz_type` CHECK，增加 `accident`、`violation`（新迁移需 DBA 审核，不回改历史迁移）；同时确认主键映射（`accidents.id` / `violation_records.id`）及 `sync_revision` 来源（可从 Outbox 自增版本或新增主表版本列；当前主表无 `sync_revision`，建议沿用 Outbox `MAX+1` 事务内分配）；
2. **事件载荷**：最小 `payload` 仅放路由/动作/实体 ID 与安全摘要（不放身份证号、手机号等敏感原文），由 Worker 按服务端白名单字段映射从 PG 实时读取并构造飞书写入体；
   - `accident`：`{action:'created|updated|investigation_added|rectification_added|closed', accidentId, revisionNo?}`
   - `violation`：`{action:'created|rectified|reviewed', violationId, checkSource?}`
3. **字段白名单契约**：与业务负责人/ChatGPT 确认必填字段、日期格式、枚举映射、附件（是否仅链接/不传敏感图）、人员脱敏规则；未确认字段一律不映射，禁止默认字段覆盖；
4. **事务边界**：事故/三违业务写入与 Outbox 同事务；Outbox 失败回滚业务；飞书失败只影响 Outbox 重试/死信，不影响 PG 主表状态；
5. **Worker 扩展**：新增聚合类型映射、目标解析、载荷构建、对账 SQL 与单测/隔离 PG 测试；目标映射缺失时 fail-closed 进入 dead/manual_review，不无限重试；
6. **验收**：真实隔离 PG 事务回滚、幂等、死信重放、并发领取、映射唯一约束、字段契约快照、审阅记录齐备后，方可把状态从 `P1_DEFERRED` 改为实施。

## 4. 本轮状态

- 事故、三违 PG 业务与审计回归 PASS（见 `07_WP-F_REGRESSION.md`）；
- 飞书映射/Outbox：**P1_DEFERRED**，无新增表映射，无错误字段映射，不阻塞 PG 正式存储与首批上线；事故/三违跨系统同步不可宣称完成。