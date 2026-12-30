#Requires -Version 7.0
# 重建隔离测试库 schema（仅 test_* 库；使用候选仓库 SQL + 本机测试专用兼容 shim）。
. "$PSScriptRoot\_common.ps1"
Assert-IsolatedTarget
Start-IsolatedPg
Set-PgEnv
$log = Join-Path $Paths.Logs 'schema-bootstrap-script.log'
"== schema bootstrap $(Get-Date -Format o) ==" | Set-Content $log
$sqlFiles = @(
  (Join-Path $Candidate 'sql\auth_schema.sql'),
  (Join-Path $Candidate 'server\sql\hse_employee_master_v59_migration.sql'),
  (Join-Path $Candidate 'sql\unified_schema.sql'),
  (Join-Path $Paths.Sql 'local-bootstrap-shims.sql'),
  (Join-Path $Candidate 'server\db\migrations\001_r03_core_tables.sql'),
  (Join-Path $Candidate 'server\db\migrations\005_r04_t0b_pkg4_attachment_gc.sql'),
  (Join-Path $Candidate 'server\db\migrations\006_r04_dual_deploy_audit_table.sql'),
  (Join-Path $Candidate 'server\db\migrations\007_r04_legacy_migration_ledger.sql'),
  (Join-Path $Candidate 'server\db\migrations\008_r04_legacy_batch_partial_status.sql'),
  (Join-Path $Candidate 'server\db\migrations\009_r04_legacy_batch_status_width.sql'),
  (Join-Path $Candidate 'server\db\migrations\010_r04_mobile_v1_operations.sql')
)
foreach ($f in $sqlFiles) {
  "== $f ==" | Add-Content $log
  if ($f -like '*unified_schema.sql') {
    # 旧版 unified_schema.sql 末尾视图依赖仓库缺失的 file_records/import_logs；记录其历史遗留错误，不以 ON_ERROR_STOP 中止。
    "NOTE: legacy unified_schema.sql 含缺失基础表导致的视图报错，仅用于建立可用的旧表子集（见本日志 ERROR 行）" | Add-Content $log
    & $Paths.Psql -h 127.0.0.1 -p $PgPort -U postgres -d $PgDb -f $f *>> $log
  } else {
    & $Paths.Psql -h 127.0.0.1 -p $PgPort -U postgres -d $PgDb -v ON_ERROR_STOP=1 -f $f *>> $log
    if ($LASTEXITCODE -ne 0) { throw "SQL 执行失败: $f（见 $log）；注意本机兼容 shim 仅用于隔离测试" }
  }
}
Push-Location $Paths.Server
try {
  $env:MIGRATION_DB_NAME=$PgDb
  node db\migrations\run-migrations.cjs --up *>> $log
  if ($LASTEXITCODE -ne 0) { throw "迁移台账执行失败，见 $log" }
} finally { Pop-Location }
"OK: schema bootstrap completed, log=$log"
