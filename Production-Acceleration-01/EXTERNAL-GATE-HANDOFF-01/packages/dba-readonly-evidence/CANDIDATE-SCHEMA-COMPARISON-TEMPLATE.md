# 候选结构对照模板 · HSE-EXTERNAL-GATE-HANDOFF-01 · 任务 B

> **重要声明**
> - 本文件是**空白对照模板**，**不是比对结果**；生产数据/结构**尚未取得**，所有「生产实测」栏在 DBA 授权只读采集前保持 **`NOT_CONFIRMED` / `NOT_RUN`**。
> - 本机隔离合成库语法验证通过 ≠ 生产结构一致；不得据本模板填写生产一致结论。
> - 候选基线以代码仓库为准；本模板内嵌的候选链快照若随仓库迁移文件增减，须同步更新。

## 1. 对照基线信息

| 项 | 候选侧（仓库） | 生产侧（待采集） |
| --- | --- | --- |
| 代码基线 / HEAD | 以交付轮次固定基线为准（见阻断报告 F-PRODUCTION-GO-LIVE-BLOCKER-REGISTER.md） | NOT_CONFIRMED |
| 迁移账本表 | `public.schema_migrations`（`version/name/sha256/execution_ms/applied_at`） | NOT_CONFIRMED |
| 候选迁移链 | `001,005,006,007,008,009,010,011,012,013,014` | NOT_CONFIRMED |
| PG 版本要求 | ≥ 16（`pg_input_is_valid`，006 迁移）；本机验证 PG17.10 | NOT_CONFIRMED |
| 采集 SQL | `sql/01`~`sql/07` | NOT_CONFIRMED |
| 对照输出 | 本模板 + `outputs/` 脱敏采集结果 | NOT_CONFIRMED |

### 1.1 候选迁移链对照（账本核对用）

| 期望版本 | 期望迁移名 | 生产账本是否入账 | 账本 name | 账本 sha256 | 账本 applied_at | 一致性结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 001 | 001_r03_core_tables | NOT_CONFIRMED | | | | |
| 005 | 005_r04_t0b_pkg4_attachment_gc | NOT_CONFIRMED | | | | |
| 006 | 006_r04_dual_deploy_audit_table | NOT_CONFIRMED | | | | |
| 007 | 007_r04_legacy_migration_ledger | NOT_CONFIRMED | | | | |
| 008 | 008_r04_legacy_batch_partial_status | NOT_CONFIRMED | | | | |
| 009 | 009_r04_legacy_batch_status_width | NOT_CONFIRMED | | | | |
| 010 | 010_r04_mobile_v1_operations | NOT_CONFIRMED | | | | |
| 011 | 011_legacy_core_schema | NOT_CONFIRMED | | | | |
| 012 | 012_runtime_module_tables | NOT_CONFIRMED | | | | |
| 013 | 013_legacy_schema_upgrade_compat | NOT_CONFIRMED | | | | |
| 014 | 014_rule_engine_observability_columns | NOT_CONFIRMED | | | | |

> 另需登记生产账本中超出上述链的版本（`sql/03` l3）：________；候选链缺失但生产已有的版本须标注为「未解释差异 / 历史遗留」并由 DBA 说明来源。

## 2. 差异分类口径

| 分类 | 定义 | 处置要求 |
| --- | --- | --- |
| 一致 | 候选定义与生产实测在类型/可空/默认值/约束/索引/外键/授权上逐项相符 | 记录证据文件即可 |
| 预期差异 | 已在文档/基线中说明的环境性差异（如历史扩展 SQL 遗留列、环境默认值、视图定义文本格式差异） | 注明依据（文档/迁移文件:行号），经 DBA/业务确认 |
| 未解释差异 | 两侧不符且无文档/基线说明 | 阻断项；不得自行在生产加列/改约束/回填，须回查代码与迁移链后复核 |
| 缺失对象 | 候选存在而生产缺失（表/列/索引/约束/函数/触发器） | 记为阻断或待评估；区分「未纳入首发」与「必须补齐」 |
| 权限差异 | 角色/成员/表授权/schema 授权与最小权限口径不符 | 交业务/安全复核；超权项列异常 |

## 3. 实例与版本对照

| 字段 | 候选/要求 | 生产实测 | 分类 | 证据文件 | 备注 |
| --- | --- | --- | --- | --- | --- |
| server_version | ≥ 16（PG16+） | NOT_CONFIRMED | | | |
| server_version_num | ≥ 160000 | NOT_CONFIRMED | | | |
| in_recovery | 生产主库应为 `false`（备库另行说明） | NOT_CONFIRMED | | | |
| TimeZone | Asia/Shanghai（以业务口径为准） | NOT_CONFIRMED | | | |
| pgcrypto | 按业务依赖核对 | NOT_CONFIRMED | | | |
| pg_input_is_valid | 存在（PG16+） | NOT_CONFIRMED | | | |
| gen_random_uuid | 存在 | NOT_CONFIRMED | | | |

## 4. 关键表结构对照（列签名）

> 逐表登记；候选列定义以仓库迁移链/历史 schema 为准。生产实测取自 `sql/06` t1。缺表记「缺失对象」，缺列记「未解释差异」或「预期差异（待依据）」。

### 4.1 A 代正式隐患台账 `hazards`

| 列名 | 候选定义（类型/可空/默认值） | 生产实测 | 分类 | 证据文件 | 备注 |
| --- | --- | --- | --- | --- | --- |
| id | bigserial PRIMARY KEY | NOT_CONFIRMED | | | |
| no | varchar（隐患编号） | NOT_CONFIRMED | | | |
| hazard_date / township / category / level / status | 见迁移 010/012 与历史 schema | NOT_CONFIRMED | | | |
| client_request_id | 唯一部分索引（010） | NOT_CONFIRMED | | | |
| source / hazard_source | 桥接标记列 | NOT_CONFIRMED | | | |
| sync_revision | Outbox 同步版本列（012） | NOT_CONFIRMED | | | |
| hazard_record_id | pending-approval 关联列（未审批，不应默认存在） | NOT_CONFIRMED | | | 存在与否均须注明，不得回填 |
| inspection_record_id | pending-approval 关联列（未审批） | NOT_CONFIRMED | | | 同上 |

### 4.2 A 代附属表

| 表 | 候选用途 | 生产是否存在 | 分类 | 证据文件 | 备注 |
| --- | --- | --- | --- | --- | --- |
| hazard_versions | 隐患版本履历 | NOT_CONFIRMED | | | |
| hazard_attachments | 隐患附件元数据 | NOT_CONFIRMED | | | |
| risk_hazard_links | 风险点—隐患多对多 | NOT_CONFIRMED | | | |

### 4.3 B 代检查中心隐患链（历史扩展 SQL，不在正式迁移链）

| 表 | 候选用途 | 生产是否存在 | 分类 | 证据文件 | 备注 |
| --- | --- | --- | --- | --- | --- |
| hazard_record | 检查中心隐患记录 | NOT_CONFIRMED | | | B 代无声明式 FK（待生产实测复核） |
| rectification_task | 整改任务 | NOT_CONFIRMED | | | `hazard_id → hazard_record.id` 为逻辑关联 |
| rectification_action | 整改措施 | NOT_CONFIRMED | | | `task_id → rectification_task.id` 为逻辑关联 |
| review_record | 复查记录 | NOT_CONFIRMED | | | 逻辑关联，无 FK 约束（待实测） |
| inspection_record | 检查记录 | NOT_CONFIRMED | | | |

### 4.4 账号 / 事件 / 日志 / 同步表

| 表 | 候选用途 | 生产是否存在 | 分类 | 证据文件 | 备注 |
| --- | --- | --- | --- | --- | --- |
| users | 登录账号 | NOT_CONFIRMED | | | 与 employee 关联 |
| employee | 员工主数据 | NOT_CONFIRMED | | | |
| hse_events | 业务事件链 | NOT_CONFIRMED | | | |
| sys_operation_log | 操作审计日志 | NOT_CONFIRMED | | | |
| pg_sync_outbox | Outbox 同步队列 | NOT_CONFIRMED | | | 飞书只读副本权威源为 PG |
| file_records / import_logs / legacy_migration_batches | 附件/导入/历史迁移台账 | NOT_CONFIRMED | | | |

## 5. 约束 / 索引 / 外键对照

| 对象类型 | 父表 | 对象名 | 候选定义 | 生产实测 | 分类 | 证据文件 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 主键 | | | | NOT_CONFIRMED | | | |
| 外键 | hazards | fk_hazards_checker_id / fk_hazards_fixer_id → employee(id) | 历史扩展 v68，ON DELETE SET NULL | NOT_CONFIRMED | | | |
| 外键 | B 代四表 | （候选无声明式 FK） | 逻辑关联 | NOT_CONFIRMED | | | 实测如有 FK 须注明来源 |
| 唯一索引 | hazards | ux_hazards_client_request_id（部分唯一） | 010 | NOT_CONFIRMED | | | |
| 索引 | hazards | idx_hazards_township / submitter / assignee 等 | 010/012 | NOT_CONFIRMED | | | |

## 6. 角色与权限对照

| 角色 / 授权项 | 候选 / 最小权限口径 | 生产实测 | 分类 | 证据文件 | 备注 |
| --- | --- | --- | --- | --- | --- |
| 应用账号 | 非超级用户、非 bypassrls、仅业务表 SELECT/必要写入 | NOT_CONFIRMED | | | |
| 只读采集账号 | 仅 SELECT/USAGE | NOT_CONFIRMED | | | |
| PUBLIC 表授权 | 不应有业务表过宽授权 | NOT_CONFIRMED | | | |
| public schema | 不应向非 DBA 授予 CREATE | NOT_CONFIRMED | | | |
| 成员关系 | 按业务角色映射 | NOT_CONFIRMED | | | 角色映射待业务裁定（B-09） |

## 7. JSON 对照记录模板（采集后填写）

```json
{
  "comparisonPackage": "HSE-EXTERNAL-GATE-HANDOFF-01-taskB-dba-readonly-evidence",
  "candidateBaseline": {"commit": "NOT_CONFIRMED", "migrationLedger": "public.schema_migrations"},
  "productionCapture": {"status": "NOT_RUN", "capturedAt": null, "evidenceFiles": []},
  "items": [
    {
      "objectKind": "table | column | primary_key | foreign_key | unique_constraint | index | view | function | trigger | role | grant",
      "objectName": "",
      "parentObject": "",
      "candidateDefinition": "",
      "productionObserved": "NOT_CONFIRMED",
      "classification": "一致 | 预期差异 | 未解释差异 | 缺失对象 | 权限差异",
      "evidenceFile": "",
      "note": ""
    }
  ],
  "openIssues": [],
  "signoff": {"dba": "", "reviewer": "", "date": null}
}
```

## 8. 未解释差异处理流程（不得在生产直接修复）

1. 记录两侧实测与证据文件；回查仓库迁移链（001~014）、历史扩展 SQL、pending-approval 文件与代码服务调用链。
2. 区分「历史遗留 / 未审批 pending 对象 / 真缺失 / 真漂移」；拿不准的一律记「未解释差异」，不得降级为「预期差异」。
3. 结构补齐、加列、加约束、数据回填必须走正式迁移链与业务审批；本模板不授权任何生产变更。
4. 对照结论由 DBA 复核、涉及权限/口径的由业务与安全复核后，方可写入准入材料。
