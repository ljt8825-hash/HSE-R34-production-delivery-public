-- =============================================================================
-- 文件：03_migration_ledger_candidate_check.sql
-- 任务：HSE-EXTERNAL-GATE-HANDOFF-01 · 任务 B · 生产 PostgreSQL 只读证据采集包
-- 阻断对应：B-02（生产迁移基线与迁移账本）；B-05（新旧隐患表 / pending-approval 关联列落地情况）；
--          PA01 DBA-4 / DBA-6；矩阵 P1-2；任务 E-3 / E-4
-- 只读性质：仅 SELECT；不执行迁移、回填、DDL/DML；不假设生产一定存在账本表或业务表。
-- 用途：
--   1) 核对正式迁移账本 public.schema_migrations（version/name/sha256/execution_ms/applied_at）
--      与仓库候选迁移链（001,005..014）的对应关系；账本缺失时返回可读诊断行，不报错。
--   2) 只读探测候选关键表与 pending-approval 关联列是否在生产存在（结构对照，不做数据回填）。
-- 输出字段说明：
--   l1 ledger_diagnostic      : ledger_exists / diagnostic_note
--   l2 expected_chain_vs_ledger: expected_version / expected_name / ledger_present /
--                                ledger_name / ledger_sha256 / ledger_execution_ms /
--                                ledger_applied_at
--   l3 ledger_extra_versions  : version / name / sha256 / applied_at（账本中超出候选链的记录）
--   l4 candidate_object_presence: object_kind / object_name / parent_table / exists
-- 口径说明：
--   - 账本 sha256 为生产登记值；与仓库迁移文件 SHA256 的一致性比对在离线侧完成
--     （仓库侧由 run-migrations.cjs listMigrationFiles 计算，见 schema-contract.json）。
--   - 候选链版本号以仓库 server/db/migrations/ 下 ^\d{3}_[a-z0-9_]+\.sql 为准；
--     本文件内嵌候选链快照，若仓库迁移文件增减，须同步更新本 CTE。
-- 脱敏要求：不输出业务明细；若账本/定义中出现账号、主机、连接串，归档前掩码。
-- 注意：本文件不执行任何生产迁移；生产账本内容在取得授权前记 NOT_CONFIRMED / NOT_RUN。
-- =============================================================================

-- l1：账本表存在性诊断（只读；to_regclass 安全探测，缺失时返回可读说明）
SELECT
    (to_regclass('public.schema_migrations') IS NOT NULL)           AS ledger_exists,
    CASE
        WHEN to_regclass('public.schema_migrations') IS NOT NULL
        THEN 'public.schema_migrations 账本存在；请核对 l2/l3 结果。'
        ELSE '未发现 public.schema_migrations 账本；可能尚未初始化或账本表名不同，请由 DBA 只读核对 information_schema.columns。'
    END                                                             AS diagnostic_note
;

-- l2：候选迁移链 vs 生产账本（左连接；账本缺失时 ledger_* 列为空，不报错）
WITH expected(version, name) AS (
    VALUES
        ('001', '001_r03_core_tables'),
        ('005', '005_r04_t0b_pkg4_attachment_gc'),
        ('006', '006_r04_dual_deploy_audit_table'),
        ('007', '007_r04_legacy_migration_ledger'),
        ('008', '008_r04_legacy_batch_partial_status'),
        ('009', '009_r04_legacy_batch_status_width'),
        ('010', '010_r04_mobile_v1_operations'),
        ('011', '011_legacy_core_schema'),
        ('012', '012_runtime_module_tables'),
        ('013', '013_legacy_schema_upgrade_compat'),
        ('014', '014_rule_engine_observability_columns')
)
SELECT
    e.version                                                       AS expected_version,
    e.name                                                          AS expected_name,
    (m.version IS NOT NULL)                                          AS ledger_present,
    m.name                                                          AS ledger_name,
    m.sha256                                                        AS ledger_sha256,
    m.execution_ms                                                  AS ledger_execution_ms,
    m.applied_at                                                    AS ledger_applied_at
FROM expected e
LEFT JOIN public.schema_migrations m ON m.version = e.version
ORDER BY e.version
;

-- l3：账本中超出候选链的版本（只读；账本缺失时结果集为空）
SELECT
    m.version                                                       AS version,
    m.name                                                          AS name,
    m.sha256                                                        AS sha256,
    m.applied_at                                                    AS applied_at
FROM public.schema_migrations m
WHERE m.version NOT IN ('001','005','006','007','008','009','010','011','012','013','014')
ORDER BY m.version
;

-- l4：候选关键表存在性探测（只读；to_regclass 安全探测，缺失即 exists=false）
SELECT
    'table'                                                         AS object_kind,
    t.relname                                                       AS object_name,
    NULL::text                                                      AS parent_table,
    (to_regclass('public.' || t.relname) IS NOT NULL)               AS exists
FROM (
    VALUES
        ('hazards'), ('hazard_versions'), ('hazard_attachments'), ('risk_hazard_links'),
        ('hazard_record'), ('rectification_task'), ('rectification_action'), ('review_record'),
        ('inspection_record'), ('hse_events'), ('users'), ('employee'),
        ('sys_operation_log'), ('file_records'), ('import_logs'),
        ('legacy_migration_batches'), ('pg_sync_outbox'), ('schema_migrations')
) AS t(relname)
ORDER BY t.relname
;

-- l5：hazards 候选列 / pending-approval 关联列存在性探测（只读；不回填、不加列）
SELECT
    'column'                                                        AS object_kind,
    c.column_name                                                   AS object_name,
    'hazards'                                                       AS parent_table,
    COUNT(*) > 0                                                    AS exists
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name   = 'hazards'
  AND c.column_name IN (
        'id', 'no', 'hazard_date', 'township', 'category', 'level', 'status',
        'client_request_id', 'source', 'hazard_source', 'sync_revision',
        'hazard_record_id', 'inspection_record_id'
  )
GROUP BY c.column_name
ORDER BY c.column_name
;
