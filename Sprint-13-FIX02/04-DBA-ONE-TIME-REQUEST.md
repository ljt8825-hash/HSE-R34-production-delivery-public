# 04-DBA-ONE-TIME-REQUEST — DBA 一次性交付请求

候选基线：`a585862f3b0b275b8f7bcd4ae52072dafd94230c`（FIX02 冻结）
责任方：DBA（主责）+ 数据架构权威方 + 后端负责人（复核）；发布审批人签收。
目标：一次性关闭 B-01～B-07 与数据库上线门禁；**所有操作生产库均为只读盘点，任何写/DDL/迁移须另行生产变更审批**。

## 1. 所需文件（一次性打包回传，禁止包含密码/连接串/密钥）

| 编号 | 交付物 | 具体要求 | 验收标准 |
| --- | --- | --- | --- |
| D1a | 权威全量 PG DDL | 除 BASE 两表外全部基础表；含列类型、非空、默认、主键、唯一、外键、CHECK、索引（含部分索引谓词）、注释、GRANT、RLS（如有）、幂等口径；注明 PG 版本与扩展 | 隔离空库可执行重建无报错、无半套结构；对象与 D4 一致 |
| D1b | BASE `public.users` / `public.employee` 权威定义 | 主键/唯一/非空/生成策略/外键引用列/RLS；不得含默认口令种子或真实生产数据 | 001 的 10 处外键目标齐全；身份/组织/数据范围列可比对 |
| D2 | 正式 Schema 冻结指纹 | 规范化口径、工具与版本、PG 版本；输出表/列/约束/索引规模哈希 + 关键对象逐个哈希；文件 SHA256 | 隔离复算逐位一致；偏差有书面裁定 |
| D3 | 正式迁移账本导出 | 版本号、文件名、SHA256、执行时间、执行人/批次、成功状态、回滚标记；注明基线起点与已执行最高版本 | 隔离按账本重建达到同一版本；候选 01/02/13/comp 的入账状态明确 |
| D4 | 表/字段/约束/索引权威清单 | CSV/JSON：schema、table、column、type、nullable、default、约束、索引、废弃/保留/迁移判定；不含业务明细行 | 与隔离库 catalog 逐项 diff，偏差清单签字 |
| D5 | 事故/隐患/三违业务契约 | 表关系、状态枚举、必填字段、报告人/调查/整改/结案与关闭权限、审计字段、附件关联 | 后端逐条对照代码；业务负责人确认 |
| D6 | Outbox/飞书同步/附件元数据数据结构 | 状态机、唯一约束、幂等键、重试/死信字段、审计/对账查询、附件元数据字段 | 与候选代码/迁移一致，反向写禁令写明 |
| D7 | 错误码与事务边界规范 | 错误码表、事务边界、失败回滚、并发一致性判定、补偿可接受条件 | 后端/安全复核签字 |
| D8 | 历史飞书数据回填与对账方案 | 源表/目标表映射、幂等键、分批、断点、失败重试、只读副本边界、对账 SQL 与差异处理 | 独立评审通过；未批准前不执行回填 |

格式：DDL 用 UTF-8 `.sql`；清单用 CSV 或 JSON；账本用 CSV/JSON；每文件放同一目录并提供 `SHA256SUMS`。**不得提交 `.env`、数据库口令、连接串、token 或生产业务敏感数据。**

## 2. 请 DBA 执行的只读命令（在授权只读会话运行，输出脱敏）

```sql
-- 1) 实例身份（不含连接串/密码）
SELECT version(), current_database(), inet_server_port(), current_setting('server_version_num');
-- 2) 对象规模与列表
SELECT table_schema, table_name FROM information_schema.tables
 WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1,2;
SELECT table_name, column_name, data_type, is_nullable, column_default, ordinal_position
 FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name, ordinal_position;
SELECT conrelid::regclass AS table_name, conname, contype, pg_get_constraintdef(oid)
 FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2;
SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1,2,3;
-- 3) 迁移账本（表名按 D3 实际；不存在则明确回答“无账本”）
SELECT * FROM public.schema_migrations ORDER BY 1;
-- 4) 候选索引建立前只读查重（不写数据）
SELECT cycle_id, target_id, deduction_source, source_table, source_id, source_detail->>'kind' kind, count(*)
 FROM public.hse_assessment_deduction
 WHERE is_deleted=FALSE AND source_id IS NOT NULL
 GROUP BY 1,2,3,4,5,6 HAVING count(*)>1;
SELECT cycle_id, target_id, deduction_source, source_table, source_detail->>'kind' kind, source_detail->>'deductKey' deduct_key, count(*)
 FROM public.hse_assessment_deduction
 WHERE is_deleted=FALSE AND source_id IS NULL
 GROUP BY 1,2,3,4,5,6 HAVING count(*)>1;
-- 5) 对象依赖/锁与扩展（只读）
SELECT extname, extversion FROM pg_extension ORDER BY 1;
SELECT count(*) AS active_connections FROM pg_stat_activity WHERE datname=current_database();
```

PG 服务端/系统只读信息（由 DBA 或运维在授权主机执行，**不输出环境变量值**）：`psql --version`、`SHOW data_directory; SHOW wal_level; SHOW archive_mode; SHOW max_connections;`、`pg_lsclusters`（Linux）。输出统一保存为 `dba-readonly-<date>.log` 并 SHA256。

执行命令（隔离复核由后端执行，不连生产）：`psql -v ON_ERROR_STOP=1 -f <D1> ...` 应仅在 `test_*` 隔离库演练；生产执行须审批后另行窗口。

## 3. 候选迁移入账与数据风险确认（需 DBA 明确回复每项）

| 候选 | 需 DBA 回答 |
| --- | --- |
| 01 `20261229_sprint12_schema_drift.sql` | 生产是否已执行同类对象？若未执行，锁表范围/预计耗时/回滚点/执行窗口 |
| 02 `20261229_sprint12_schema_drift_02_assessment_tables.sql` | 生产哪些列/表已存在？存量 NULL 与默认值影响行数？ |
| 13 `20261229_sprint13_assessment_deduction_dedup.sql` | 只读查重是否 0 重复？若重复，清理方案与责任人；唯一索引建立锁评估 |
| comp `20261230_fix01_assessment_event_compensation.sql` | 是否批准作为 FIX01/FIX02 拆包内候选入账？账本版本号/文件 SHA256/执行顺序 |
| 账本 | 正式 `schema_migrations` 是否存在？如何写入候选版本并保留审计？ |

## 4. 责任人与验收

| 角色 | 责任 | 签名/日期 |
| --- | --- | --- |
| DBA | 提供 D1–D4、D7、只读盘点、查重、生产审批后执行与回执 | 待回填 |
| 数据架构权威方 | 确认 D1/D2/D4 权威性、D5/D6 契约、D8 回填 | 待回填 |
| 后端负责人 | 对照代码与隔离复算、处理差异、执行生产窗口脚本（经 DBA 授权） | 待回填 |
| 发布审批人 | 批准生产变更；验收 D1–D8 与执行后指纹 | 待回填 |

**一次性请求**：请在一次回复中提交全部 D1–D8 + 只读输出 + 每项候选回答；缺少任一项则 `DATABASE_AUTHORITY_BLOCKED` 保持，不能进入生产发布审批。