# WP-C：候选迁移执行与回滚方案（待审批，不执行）

- 任务：`HSE-UNIFIED-PRODUCTION-READINESS-01`
- 适用对象：候选 `c0f23a1810c6e1326b097c6a7ffd2e263e110936` 的正式迁移链，重点 `011_r04_hazard_versions_audit.sql`
- 当前状态：**方案文档，未在生产执行任何 DDL/DML；生产 PostgreSQL 只读入口尚未取得。**
- 前置文档：`WP-C-PRODUCTION-PG-SCHEMA-AUDIT.md`、`WP-C-READONLY-SQL.sql`

## 1. 目标与非目标

目标：在项目所有者审批后，以可回滚、可验证、可审计的方式，将候选所需 schema 迁移到生产 PostgreSQL，并验证正式隐患写入仍满足 PostgreSQL 唯一存储、版本记录与 Outbox 同事务。

非目标：本轮不迁移生产数据、不创建表、不执行 SQL 写操作、不切流、不修改生产配置。不得把隔离 PG17 的执行结果写成生产执行证据。

## 2. 开始前必须满足的准入条件（GATES）

| Gate | 条件 | 当前状态 |
|---|---|---|
| G0 生产 PG 入口 | 项目所有者提供只读/后续迁移账号、地址、库名、网络白名单 | **未满足** |
| G1 只读审计 | `WP-C-READONLY-SQL.sql` 在生产执行成功，原始 `.out` 归档；`05-08` schema 快照、`11-14` 010/011 对象、`15` 孤儿/重复数据、`17` 权限检查均已复核 | **未执行** |
| G2 兼容性结论 | 010 索引/列/类型差异清单无未解释 CONFLICT；`hazard_versions` 结构/孤儿/重复样本经 DBA 与开发确认 | **未开始** |
| G3 备份 | 生产数据库完成可恢复备份（物理或逻辑），验证备份可读，记录备份位置、SHA256、恢复负责人 | **未开始** |
| G4 维护窗口 | 获准窗口、通知业务方、停止/限制旧写入口（如适用）、明确恢复时间点 | **未批准** |
| G5 迁移审批 | 项目所有者和 DBA 签字确认迁移 SQL 版本、执行顺序、回滚命令与责任人 | **未批准** |
| G6 应用兼容 | 部署候选 Express 前，数据库迁移与代码版本绑定清单、功能开关、健康检查已备齐 | **未部署** |

> 任何 Gate 未满足，不得执行生产迁移。

## 3. 候选迁移链与执行顺序

候选迁移目录（来自 `c0f23a18` 工作树）当前可见：

```
001_r03_core_tables.sql
005_r04_t0b_pkg4_attachment_gc.sql
006_r04_dual_deploy_audit_table.sql
007_r04_legacy_migration_ledger.sql
008_r04_legacy_batch_partial_status.sql
009_r04_legacy_batch_status_width.sql
010_r04_mobile_v1_operations.sql
011_r04_hazard_versions_audit.sql
```

执行原则：

1. **先只读探测，后备份，再按迁移台账顺序执行**；本轮未获得生产迁移台账，实际“已执行到哪一版”必须由 `10_migration_history_objects` 和任何已有迁移记录表确认，不能按本地目录编号猜测。
2. `011` 仅在其依赖的 `hazards` 表及前序迁移状态满足时执行；若 `hazard_versions` 不存在会新建；若存在旧运行期表则执行兼容/孤儿/重复检查。
3. 不得跳过 `010` 直接手工建 `011`；不得对生产库使用本地未审计脚本。
4. 所有迁移应在独立受控运维会话执行，记录 SQL 文件 SHA256、执行人、开始/结束时间、psql 退出码、完整输出。

## 4. 011 迁移风险分析（逐项）

| 风险 | 触发条件 | 影响 | 检测方法 | 缓解 |
|---|---|---|---|---|
| 结构不兼容 | 旧运行期 `hazard_versions` 缺列/类型不同/无主键 | 011 在 `DO` 检查处 `RAISE EXCEPTION`，事务回滚，迁移中止 | 只读 SQL `14_011_expected_columns`、`14_011_primary_key_check` | 先确认旧表定义；由 DBA 决定停机窗口内一次性兼容修复并备份，不在本方案中自动改表 |
| 孤儿版本行 | `hazard_versions.hazard_id` 找不到 `hazards.id` | 011 fail-closed 中止，不删除历史 | `15_011_orphan_rows`、`15_011_orphan_samples` | 先由业务/开发确认孤儿来源；备份后单独制定数据修复审批；禁止迁移脚本自动删除 |
| 重复版本 | 同一 `hazard_id` 多条相同 `version`（历史 `1.0` 重复） | 011 按 `(created_at,id)` 重编号并修改 `version`；映射表写入 `migration_011_hazard_version_remap`；读取旧版本号的历史接口/报表可能受影响 | `15_011_data_summary` 的 `duplicate_version_groups`、`15_011_duplicate_samples` | 先评估数量与业务影响；备份后执行；保留 remap 表；通知依赖旧版本号的报表/接口 |
| 唯一索引构建锁 | `hazard_versions` 数据量大或存在长事务 | `CREATE UNIQUE INDEX` 可能阻塞写入，延长锁等待 | 检查表大小、活跃事务、`pg_stat_activity`（只读）；维护窗口执行 | 选择低峰窗口；评估 `CREATE INDEX CONCURRENTLY` 不可在事务块中的限制；按 DBA 方案执行，禁止贸然并发重试 |
| 全表重编号长事务 | `hazard_versions` 行数多，逐隐患循环更新 | 长时间持锁、WAL 增长、回滚时间长 | 只读统计行数与重复组数量；维护窗口内监控 | 预留窗口；备份；分批策略需另行设计并审批，不得直接改 011 脚本 |
| 外键检查锁/失败 | `hazards` 表被锁或存在孤儿 | ADD CONSTRAINT 失败并回滚 | `15_011_orphan_rows` + 锁等待监控 | 先解决孤儿；低峰执行 |
| 顺序依赖 | 010 未执行/缺少既有索引 | 011 依赖 `hazards` 存在；应用启动依赖 001-011 全体 | 只读 SQL `11-14`、迁移历史表 | 按顺序执行；不得跳版 |
| 数据回滚困难 | 已执行 011 后业务产生新版本记录 | 011 down 只删除唯一索引与外键，不删除审计表/映射表，避免破坏历史；直接恢复到迁移前备份会丢失新数据 | 记录备份时间点、关闭/限制新写入后再迁移 | 采用“前进兼容优先、谨慎回滚”；重大故障时按批准的回滚点恢复备份并接受时间点数据损失，须业务确认 |
| 连接权限不足 | 只读/迁移账号缺 schema 权限或只读事务 | 无法读取结构/SQL 失败 | `02_roles_privileges`、`17_table_privileges_for_current_role` | 由 DBA 按最小权限授予；不得给应用账号 superuser |

## 5. 候选 `011` 的回滚边界（源码事实）

候选回滚文件 `011_r04_hazard_versions_audit_down.sql` 仅执行：

```sql
DROP INDEX IF EXISTS public.ux_hazard_versions_hazard_version;
ALTER TABLE public.hazard_versions DROP CONSTRAINT IF EXISTS fk_hazard_versions_hazard;
```

设计意图是保守回滚：

- **不删除** `public.hazard_versions`（保留历史审计）；
- **不删除** `public.migration_011_hazard_version_remap`（保留重复版本重编号的追溯映射）；
- 回滚后会失去 `(hazard_id, version)` 唯一约束和 `hazard_id → hazards(id)` 外键，因此**回滚只用于紧急兼容处理，不能作为长期运行状态**；恢复后需再次受控前滚 011。

## 6. 备份与恢复步骤（待审批模板）

1. **备份前检查**：记录数据库版本、库大小、`pg_stat_activity` 长事务、`hazard_versions`（若存在）行数/大小。
2. **逻辑备份**：使用只读/备份专用账号执行经 DBA 批准的 `pg_dump`（自定义格式），将备份文件写入受控存储；记录文件大小、SHA256、时间戳与执行人。禁止把含敏感数据的备份上传公开仓库。
3. **备份验证**：在隔离恢复环境验证备份可读/可恢复，记录验证结果；生产恢复演练不得占用生产库。
4. **迁移前快照**：记录当前 schema/索引/约束哈希或只读 SQL 输出，保存 `WP-C-READONLY-SQL.sql` 的迁移前 `.out`。
5. **执行迁移**：按迁移台账逐文件、单事务执行；记录每个文件 SHA256、退出码、原始输出；遇错立即停止，不重试未确认状态的写入。
6. **迁移后验证**：重复执行只读 SQL 对比 `14-16` 段；核查 `hazard_versions` 行数、重复组为 0、孤儿为 0、唯一索引有效、外键存在、remap 行数；应用做健康检查/只读查询/事务性写入测试（仅在审批后的测试窗口，不在本轮执行）。
7. **回滚触发条件**：迁移失败且事务已回滚无需操作；迁移成功后出现关键功能不可用/数据不一致且无法短时修复，由项目所有者决定执行回滚方案。
8. **恢复步骤**：停止/冻结新写入 → 执行批准的 down 脚本或按时间点恢复备份 → 复核 schema/数据 → 恢复服务或保持只读 → 记录事故与恢复报告。恢复点目标（RPO）/恢复时间目标（RTO）由项目所有者确认；目前无生产 PG，无法实测。

## 7. 上线顺序建议（数据库侧，待审批）

1. 项目所有者提供只读入口 → 执行 `WP-C-READONLY-SQL.sql` 并归档；
2. 只读审计通过后，评估本机/托管 PG 承载方案与备份策略；
3. 批准维护窗口，备份→按 001-011 次序迁移（仅执行生产实际缺失且经确认的迁移）；
4. 迁移后只读复核；
5. 部署 Express/Worker 与 Node 22 运行环境（另行审批）；
6. 应用读写验收与旧写入入口收口（见 WP-D）；
7. 小范围受控切流；未满足 Gate 前保持当前生产不变。

## 8. 当前结论

- 方案已给出，但 **生产迁移仍为 NOT_EXECUTED / BLOCKED**；
- 任何具体生产迁移、DDL/DML、备份写入、服务重启或配置修改都必须等待项目所有者明确授权；
- 本方案不构成 `PRODUCTION_READY` 或 `GO-LIVE_APPROVED`。
