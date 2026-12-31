param(
  [string]$DatabaseName = 'test_r4_legacy_jsonb_01',
  [string]$MigrationDatabaseName = 'test_r4_legacy_jsonb_006_01',
  [int]$Port = 55437,
  [string]$OutputDir = 'F:\hse-local-test\logs\r4-legacy-jsonb',
  [string]$PsqlPath = 'D:\PostgreSQL\17\bin\psql.exe',
  [string]$PgHost = '127.0.0.1',
  [string]$PgUser = 'postgres'
)
$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
foreach ($db in @($DatabaseName, $MigrationDatabaseName)) {
  if ($db -notmatch '^test_[A-Za-z0-9_]+$') { throw "Refusing non-test database: $db" }
  if ($db -match 'prod|production|postgres92|hse_prod') { throw "Refusing reserved/production-like database: $db" }
}
if ($Port -eq 5432) { throw 'Refusing default PostgreSQL port 5432' }
if ($PgHost -ne '127.0.0.1') { throw "Refusing non-local host: $PgHost" }
$OutputDir = [System.IO.Path]::GetFullPath($OutputDir)
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$logFile = Join-Path $OutputDir 'legacy-audit-jsonb-test.log'
$resultFile = Join-Path $OutputDir 'legacy-audit-jsonb-result.json'
$logLines = New-Object System.Collections.Generic.List[string]
function Log([string]$m) {
  $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $m"
  $logLines.Add($line)
  Write-Host $line
}
function Invoke-Psql([string]$Db, [string]$Sql, [string]$Label, [switch]$File) {
  if ($File) { $out = & $PsqlPath -w -h $PgHost -p $Port -U $PgUser -d $Db -v ON_ERROR_STOP=1 -X -q -f $Sql 2>&1 }
  else { $out = & $PsqlPath -w -h $PgHost -p $Port -U $PgUser -d $Db -v ON_ERROR_STOP=1 -X -Atqc $Sql 2>&1 }
  $code = $LASTEXITCODE
  if ($out) { $out | ForEach-Object { Log "  [psql] $_" } }
  if ($code -ne 0) { throw "$Label failed (exit=$code)" }
  return ($out -join "`n").Trim()
}
$steps = New-Object System.Collections.Generic.List[object]
$failures = New-Object System.Collections.Generic.List[string]
$candidateHead = if ($env:CANDIDATE_HEAD) { $env:CANDIDATE_HEAD.Trim() } else { (& git -C $RepoRoot rev-parse HEAD 2>$null | Out-String).Trim() }
function Check([string]$Name, [bool]$Condition, [string]$Detail) {
  $steps.Add([pscustomobject]@{ name = $Name; pass = $Condition; detail = $Detail })
  if ($Condition) { Log "PASS  $Name :: $Detail" } else { Log "FAIL  $Name :: $Detail"; $failures.Add("$Name :: $Detail") }
}
function Reset-TestDb([string]$Db) {
  Invoke-Psql 'postgres' "DROP DATABASE IF EXISTS `"$Db`" WITH (FORCE);" 'DROP DATABASE' | Out-Null
  Invoke-Psql 'postgres' "CREATE DATABASE `"$Db`" ENCODING 'UTF8' TEMPLATE template0;" 'CREATE DATABASE' | Out-Null
}
function Get-Fingerprint([string]$Db) {
  return Invoke-Psql $Db "SELECT md5(string_agg(x, E'\n' ORDER BY x)) FROM (
    SELECT 'col|'||table_name||'|'||column_name||'|'||data_type||'|'||coalesce(character_maximum_length::text,'')||'|'||is_nullable||'|'||coalesce(column_default,'') AS x
      FROM information_schema.columns WHERE table_schema='public' AND table_name='sys_operation_log'
    UNION ALL
    SELECT 'idx|'||tablename||'|'||indexname||'|'||indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='sys_operation_log'
  ) s;" 'SCHEMA FINGERPRINT'
}
$fixture = Join-Path $PSScriptRoot 'legacy-audit-jsonb-fixture.sql'
$snapshotSql = @"
SELECT json_build_object(
  'rowCount', (SELECT count(*) FROM sys_operation_log WHERE id BETWEEN 98001 AND 98012),
  'totalCount', (SELECT count(*) FROM sys_operation_log),
  'rows', (
    SELECT json_agg(json_build_object(
      'id', id,
      'module', module,
      'action', action,
      'target_id', target_id,
      'operator', operator,
      'ip', ip,
      'username', username,
      'ip_address', ip_address,
      'dataType', (SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='sys_operation_log' AND column_name='detail'),
      'detail', detail,
      'detailType', jsonb_typeof(detail),
      'legacyText', CASE WHEN jsonb_typeof(detail)='object' THEN detail->>'legacy_text' ELSE NULL END
    ) ORDER BY id)
    FROM sys_operation_log WHERE id BETWEEN 98001 AND 98012
  )
);
"@
$beforeSql = @"
SELECT json_build_object(
  'rowCount', (SELECT count(*) FROM sys_operation_log WHERE id BETWEEN 98001 AND 98012),
  'rows', (
    SELECT json_agg(json_build_object('id', id, 'detail', detail, 'detailMd5', md5(coalesce(detail, '<NULL>')), 'operator', operator, 'ip', ip, 'created_at', created_at) ORDER BY id)
    FROM sys_operation_log WHERE id BETWEEN 98001 AND 98012
  )
);
"@
function Verify-ConvertedRows($snap, [string]$label) {
  $rows = @($snap.rows)
  $by = @{}; foreach ($r in $rows) { $by[[int]$r.id] = $r }
  Check "${label}_row_count_12" ($snap.rowCount -eq 12 -and $rows.Count -eq 12) "rowCount=$($snap.rowCount) total=$($snap.totalCount)"
  Check "${label}_data_type_jsonb" (@($rows | Select-Object -ExpandProperty dataType -Unique) -join ',' -eq 'jsonb') "detail data_type=jsonb"
  Check "${label}_plain_text_legacy_text" ($by[98001].detailType -eq 'object' -and $by[98001].legacyText -eq '普通历史文本：新增隐患并完成整改') "98001 detailType=$($by[98001].detailType)"
  Check "${label}_valid_object_converted" ($by[98002].detailType -eq 'object' -and $by[98002].detail.oldField -eq '保留JSON' -and $by[98002].detail.nested.ok -eq $true -and $by[98002].detail.n -eq 12 -and $null -eq $by[98002].PSObject.Properties['legacyText'].Value) "98002 object fields preserved"
  Check "${label}_valid_array_converted" ($by[98003].detailType -eq 'array' -and $by[98003].detail.Count -eq 2 -and $by[98003].detail[0].id -eq 1 -and $by[98003].detail[1].msg -eq '保留') "98003 array length=$($by[98003].detail.Count)"
  Check "${label}_invalid_brace_legacy_text" ($by[98004].detailType -eq 'object' -and $by[98004].legacyText -eq '{不是合法JSON: 用户填写内容 含中文与冒号') "98004 invalid { preserved as legacy_text"
  Check "${label}_invalid_bracket_legacy_text" ($by[98005].detailType -eq 'object' -and $by[98005].legacyText -eq '[2026-12-31 普通记录未闭合 开头为左方括号') "98005 invalid [ preserved as legacy_text"
  Check "${label}_empty_string_to_null" ($null -eq $by[98006].detail -and $null -eq $by[98006].detailType) "98006 empty string -> NULL"
  Check "${label}_null_stays_null" ($null -eq $by[98007].detail -and $null -eq $by[98007].detailType) "98007 NULL -> NULL"
  Check "${label}_whitespace_to_null" ($null -eq $by[98008].detail -and $null -eq $by[98008].detailType) "98008 whitespace -> NULL"
  Check "${label}_bare_brace_legacy_text" ($by[98009].detailType -eq 'object' -and $by[98009].legacyText -eq '{') "98009 '{' preserved"
  Check "${label}_bare_bracket_legacy_text" ($by[98010].detailType -eq 'object' -and $by[98010].legacyText -eq '[') "98010 '[' preserved"
  Check "${label}_whitespace_wrapped_object" ($by[98011].detailType -eq 'object' -and $by[98011].detail.trimmed -eq $true) "98011 trimmed valid object converted"
  Check "${label}_invalid_quote_legacy_text" ($by[98012].detailType -eq 'object' -and $by[98012].legacyText -eq '{bad json "quote":"unclosed}') "98012 invalid quote preserved"
  Check "${label}_metadata_backfilled" ($by[98001].username -eq 'legacy_op' -and $by[98001].operator -eq 'legacy_op' -and $by[98001].ip_address -eq '10.0.0.1' -and $by[98001].ip -eq '10.0.0.1') "username/ip_address backfilled from legacy operator/ip"
}
$sw = [System.Diagnostics.Stopwatch]::StartNew()
try {
  Log "=== legacy audit JSONB boundary test start; db=$DatabaseName migrationDb=$MigrationDatabaseName host=${PgHost}:$Port repo=$RepoRoot"
  if (-not (Test-Path -LiteralPath $fixture)) { throw "fixture SQL missing: $fixture" }
  Log "postgres version: $(& $PsqlPath -w -h $PgHost -p $Port -U $PgUser -d postgres -v ON_ERROR_STOP=1 -X -Atqc 'SHOW server_version;' 2>&1)"

  # ---- A. 完整候选初始化链（unified_schema.sql -> migrations 001..014）----
  Reset-TestDb $DatabaseName
  Invoke-Psql $DatabaseName $fixture 'APPLY JSONB FIXTURE (bootstrap chain)' -File | Out-Null
  $before = Invoke-Psql $DatabaseName $beforeSql 'CAPTURE BEFORE (bootstrap chain)'
  $before | Set-Content -LiteralPath (Join-Path $OutputDir 'bootstrap-before-snapshot.json') -Encoding UTF8
  $beforeObj = $before | ConvertFrom-Json
  Check 'fixture_prepared_before_bootstrap' ($beforeObj.rowCount -eq 12) "old sys_operation_log rows=12, detail TEXT"

  $bootstrap = Join-Path $RepoRoot 'server\scripts\local-test-bootstrap.ps1'
  $bootLog = Join-Path $OutputDir 'bootstrap-on-jsonb-fixture.log'
  $bootOut = & pwsh -NoProfile -File $bootstrap -DatabaseName $DatabaseName -Port $Port -LogDirectory (Join-Path $OutputDir 'bootstrap-logs') 2>&1
  $bootCode = $LASTEXITCODE
  $bootOut | Set-Content -LiteralPath $bootLog -Encoding UTF8
  Check 'bootstrap_on_legacy_exit0' ($bootCode -eq 0) "exit=$bootCode log=$bootLog"
  if ($bootCode -ne 0) { throw "bootstrap failed exit=$bootCode" }

  $after = Invoke-Psql $DatabaseName $snapshotSql 'CAPTURE AFTER BOOTSTRAP'
  $after | Set-Content -LiteralPath (Join-Path $OutputDir 'bootstrap-after-snapshot.json') -Encoding UTF8
  $afterObj = $after | ConvertFrom-Json
  Verify-ConvertedRows $afterObj 'bootstrap'

  $fpBeforeA = Get-Fingerprint $DatabaseName
  foreach ($rel in @('sql\unified_schema.sql','server\db\migrations\006_r04_dual_deploy_audit_table.sql','server\db\migrations\013_legacy_schema_upgrade_compat.sql')) {
    Invoke-Psql $DatabaseName (Join-Path $RepoRoot $rel) "REPEAT $rel" -File | Out-Null
  }
  $env:DB_HOST = $PgHost; $env:DB_PORT = [string]$Port; $env:DB_USER = $PgUser; $env:DB_PASSWORD = ''; $env:DB_NAME = $DatabaseName; $env:MIGRATION_DB_NAME = $DatabaseName; $env:NODE_ENV = 'test'
  $rrOut = & node (Join-Path $RepoRoot 'server\db\migrations\run-migrations.cjs') --up 2>&1
  $rrCode = $LASTEXITCODE
  $rrOut | Set-Content -LiteralPath (Join-Path $OutputDir 'migration-runner-repeat.log') -Encoding UTF8
  Check 'migration_runner_repeat_exit0' ($rrCode -eq 0) "run-migrations.cjs --up repeat exit=$rrCode"
  $fpAfterA = Get-Fingerprint $DatabaseName
  $fpBeforeA | Set-Content -LiteralPath (Join-Path $OutputDir 'schema-fingerprint-before-repeat.txt') -Encoding UTF8
  $fpAfterA | Set-Content -LiteralPath (Join-Path $OutputDir 'schema-fingerprint-after-repeat.txt') -Encoding UTF8
  Check 'bootstrap_repeat_schema_stable' ($fpBeforeA -eq $fpAfterA) "before=$fpBeforeA after=$fpAfterA"
  $afterRepeatA = Invoke-Psql $DatabaseName $snapshotSql 'CAPTURE AFTER REPEAT (bootstrap chain)' | ConvertFrom-Json
  $afterRepeatA | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $OutputDir 'bootstrap-after-repeat-snapshot.json') -Encoding UTF8
  Check 'bootstrap_repeat_data_stable' ((($afterRepeatA | ConvertTo-Json -Depth 12 -Compress) -eq ($afterObj | ConvertTo-Json -Depth 12 -Compress))) "all 12 rows details unchanged after repeat"

  # ---- B. 独立执行迁移 006 的 TEXT -> JSONB 路径 ----
  Reset-TestDb $MigrationDatabaseName
  Invoke-Psql $MigrationDatabaseName $fixture 'APPLY JSONB FIXTURE (006 chain)' -File | Out-Null
  Invoke-Psql $MigrationDatabaseName (Join-Path $RepoRoot 'server\db\migrations\006_r04_dual_deploy_audit_table.sql') 'RUN 006 DIRECTLY' -File | Out-Null
  $after006 = Invoke-Psql $MigrationDatabaseName $snapshotSql 'CAPTURE AFTER 006' | ConvertFrom-Json
  $after006 | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $OutputDir 'm006-after-snapshot.json') -Encoding UTF8
  Verify-ConvertedRows $after006 'm006'
  $fpBeforeB = Get-Fingerprint $MigrationDatabaseName
  Invoke-Psql $MigrationDatabaseName (Join-Path $RepoRoot 'server\db\migrations\006_r04_dual_deploy_audit_table.sql') 'REPEAT 006' -File | Out-Null
  $fpAfterB = Get-Fingerprint $MigrationDatabaseName
  Check 'm006_repeat_schema_stable' ($fpBeforeB -eq $fpAfterB) "before=$fpBeforeB after=$fpAfterB"
  $afterRepeatB = Invoke-Psql $MigrationDatabaseName $snapshotSql 'CAPTURE AFTER 006 REPEAT' | ConvertFrom-Json
  Check 'm006_repeat_data_stable' ((($afterRepeatB | ConvertTo-Json -Depth 12 -Compress) -eq ($after006 | ConvertTo-Json -Depth 12 -Compress))) "all 12 rows unchanged after 006 repeat"
} catch {
  $e = $_
  Log "EXCEPTION: $($e.Exception.Message)"
  $failures.Add("EXCEPTION: $($e.Exception.Message)")
} finally {
  $sw.Stop()
  $passed = $failures.Count -eq 0
  $result = [pscustomobject]@{
    task = 'HSE-LOCAL-TEST-ENVIRONMENT-04'
    candidateHead = $candidateHead
    database = $DatabaseName
    migration_database = $MigrationDatabaseName
    mode = 'legacy-audit-jsonb-boundary'
    pass = $passed
    elapsed_ms = $sw.ElapsedMilliseconds
    steps = $steps
    failures = $failures
    output_dir = $OutputDir
  }
  $result | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $resultFile -Encoding UTF8
  $logLines.Add("[summary] pass=$passed failures=$($failures.Count) elapsed_ms=$($sw.ElapsedMilliseconds)")
  $logLines | Set-Content -LiteralPath $logFile -Encoding UTF8
  Log ("=== done pass=$passed failures=$($failures.Count) result=$resultFile")
  if (-not $passed) { exit 1 }
}
