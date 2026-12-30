# FIX03 WP-A 隔离库重建脚本（test_hse_fix03_wpa @ 127.0.0.1:55435，trust）
# 只读参考 FIX02 pg_restore.log；禁止连 5432/55432/55433/55434/腾讯云/生产。
$env:PGPASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$bin = 'D:\PostgreSQL\17\bin'
$base = 'F:\hse-sprint13-fix03-gate\worktrees\wp-a\server\sql'
$db = 'test_hse_fix03_wpa'

& "$bin\psql.exe" -h 127.0.0.1 -p 55435 -U postgres -c "DROP DATABASE IF EXISTS $db;"
& "$bin\psql.exe" -h 127.0.0.1 -p 55435 -U postgres -c "CREATE DATABASE $db;"
& "$bin\pg_restore.exe" -h 127.0.0.1 -p 55435 -U postgres --no-owner --no-privileges -d $db 'F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump'
if ($LASTEXITCODE -ne 0) { Write-Error "pg_restore failed $LASTEXITCODE"; exit 1 }

$sqls = @(
  "$base\pending-approval\20261229_sprint12_schema_drift.sql",
  "$base\pending-approval\20261229_sprint12_schema_drift_02_assessment_tables.sql",
  "$base\pending-approval\20261229_sprint13_assessment_deduction_dedup.sql",
  "$base\pending-approval\20261230_fix01_assessment_event_compensation.sql",
  "$base\_131_hse_assessment_standard.sql"
)
foreach ($s in $sqls) {
  & "$bin\psql.exe" -h 127.0.0.1 -p 55435 -U postgres -d $db -v ON_ERROR_STOP=1 -f $s
  if ($LASTEXITCODE -ne 0) { Write-Error "SQL failed: $s"; exit 1 }
}
Write-Host "DB $db ready"
