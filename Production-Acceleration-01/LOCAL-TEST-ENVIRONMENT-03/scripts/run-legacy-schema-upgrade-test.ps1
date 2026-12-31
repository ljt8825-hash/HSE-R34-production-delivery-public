param(
  [string]$DatabaseName = 'test_r3_legacy_upgrade_01',
  [int]$Port = 55436,
  [string]$OutputDir = 'F:\hse-local-test\logs\r3-legacy-upgrade',
  [string]$PsqlPath = 'D:\PostgreSQL\17\bin\psql.exe',
  [string]$PgHost = '127.0.0.1',
  [string]$PgUser = 'postgres'
)
$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if ($DatabaseName -notmatch '^test_[A-Za-z0-9_]+$') { throw "Refusing non-test database: $DatabaseName" }
if ($PgHost -ne '127.0.0.1') { throw "Refusing non-local host: $PgHost" }
if ($DatabaseName -match 'prod|production|postgres92|hse_prod') { throw "Refusing reserved/production-like database: $DatabaseName" }
$OutputDir = [System.IO.Path]::GetFullPath($OutputDir)
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$logFile = Join-Path $OutputDir 'legacy-schema-upgrade.log'
$resultFile = Join-Path $OutputDir 'legacy-schema-upgrade-result.json'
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
function Check([string]$Name, [bool]$Condition, [string]$Detail) {
  $steps.Add([pscustomobject]@{ name = $Name; pass = $Condition; detail = $Detail })
  if ($Condition) { Log "PASS  $Name :: $Detail" } else { Log "FAIL  $Name :: $Detail"; $failures.Add("$Name :: $Detail") }
}
$sw = [System.Diagnostics.Stopwatch]::StartNew()
try {
  Log "=== legacy schema upgrade test start; db=$DatabaseName host=${PgHost}:$Port repo=$RepoRoot"
  Invoke-Psql 'postgres' "DROP DATABASE IF EXISTS `"$DatabaseName`" WITH (FORCE);" 'DROP DATABASE' | Out-Null
  Invoke-Psql 'postgres' "CREATE DATABASE `"$DatabaseName`" ENCODING 'UTF8' TEMPLATE template0;" 'CREATE DATABASE' | Out-Null

  # ---- 1. 建立代表性历史数据库夹具 ----
  $fixture = Join-Path $PSScriptRoot 'legacy-schema-upgrade-fixture.sql'
  if (-not (Test-Path -LiteralPath $fixture)) { throw "fixture SQL missing: $fixture" }
  Invoke-Psql $DatabaseName $fixture 'APPLY LEGACY FIXTURE' -File | Out-Null
  $before = Invoke-Psql $DatabaseName @"
SELECT json_build_object(
  'capturedAt', now(),
  'rowCounts', json_build_object(
    'sys_operation_log', (SELECT count(*) FROM sys_operation_log),
    'employee', (SELECT count(*) FROM employee),
    'employee_assignment', (SELECT count(*) FROM employee_assignment),
    'hse_org_unit', (SELECT count(*) FROM hse_org_unit),
    'file_records', (SELECT count(*) FROM file_records),
    'import_logs', (SELECT count(*) FROM import_logs),
    'hazards', (SELECT count(*) FROM hazards),
    'grid_inspection_records', (SELECT count(*) FROM grid_inspection_records)
  ),
  'sys_operation_log', (SELECT json_agg(json_build_object('id',id,'module',module,'action',action,'target_id',target_id,'operator',operator,'ip',ip,'detail',detail,'created_at',created_at) ORDER BY id) FROM sys_operation_log),
  'employee', (SELECT json_agg(json_build_object('id',id,'employee_code',employee_code,'name',name,'is_deleted',is_deleted) ORDER BY id) FROM employee),
  'employee_assignment', (SELECT json_agg(json_build_object('id',id,'employee_id',employee_id,'org_unit_id',org_unit_id,'position_id',position_id,'is_primary',is_primary,'is_current',is_current,'status',status,'is_deleted',is_deleted) ORDER BY id) FROM employee_assignment),
  'hse_org_unit', (SELECT json_agg(json_build_object('id',id,'org_code',org_code,'org_name',org_name,'is_deleted',is_deleted) ORDER BY id) FROM hse_org_unit),
  'file_records', (SELECT json_agg(json_build_object('id',id,'filename',filename,'original_name',original_name,'filepath',filepath,'size',size,'uploaded_by',uploaded_by) ORDER BY id) FROM file_records),
  'import_logs', (SELECT json_agg(json_build_object('id',id,'file_record_id',file_record_id,'module_type',module_type,'total_rows',total_rows,'status',status,'operator',operator) ORDER BY id) FROM import_logs),
  'hazards', (SELECT json_agg(json_build_object('id',id,'no',no,'description',description,'status',status,'remark',remark,'is_deleted',is_deleted) ORDER BY id) FROM hazards),
  'grid_inspection_records', (SELECT json_agg(json_build_object('id',id,'area_team',area_team,'personnel_name',personnel_name,'violation_behavior',violation_behavior,'inspection_date',inspection_date) ORDER BY id) FROM grid_inspection_records)
);
"@ 'CAPTURE BEFORE'
  $before | Set-Content -LiteralPath (Join-Path $OutputDir 'before-snapshot.json') -Encoding UTF8
  Check 'fixture_created' ((Test-Path (Join-Path $OutputDir 'before-snapshot.json')) -and $before.Length -gt 100) "old tables and rows prepared in $DatabaseName"

  # ---- 2. 执行候选初始化/迁移链（非 Reset，保留历史结构与数据）----
  $bootstrap = Join-Path $RepoRoot 'server\scripts\local-test-bootstrap.ps1'
  $bootLog = Join-Path $OutputDir 'bootstrap-on-legacy.log'
  $bootOut = & pwsh -NoProfile -File $bootstrap -DatabaseName $DatabaseName -Port $Port -LogDirectory (Join-Path $OutputDir 'bootstrap-logs') 2>&1
  $bootCode = $LASTEXITCODE
  $bootOut | Set-Content -LiteralPath $bootLog -Encoding UTF8
  $steps.Add([pscustomobject]@{ name = 'bootstrap_on_legacy_exit'; pass = ($bootCode -eq 0); detail = "exit=$bootCode; log=$bootLog" })
  Log "bootstrap-on-legacy exit=$bootCode"

  if ($bootCode -eq 0) {
    $after = Invoke-Psql $DatabaseName @"
SELECT json_build_object(
  'capturedAt', now(),
  'rowCounts', json_build_object(
    'sys_operation_log', (SELECT count(*) FROM sys_operation_log),
    'employee', (SELECT count(*) FROM employee),
    'employee_assignment', (SELECT count(*) FROM employee_assignment),
    'hse_org_unit', (SELECT count(*) FROM hse_org_unit),
    'file_records', (SELECT count(*) FROM file_records),
    'import_logs', (SELECT count(*) FROM import_logs),
    'hazards', (SELECT count(*) FROM hazards),
    'grid_inspection_records', (SELECT count(*) FROM grid_inspection_records)
  ),
  'sys_operation_log', (SELECT json_agg(json_build_object('id',id,'user_id',user_id,'username',username,'module',module,'action',action,'target_id',target_id,'operator',operator,'ip',ip,'ip_address',ip_address,'description',description,'detail',detail,'detail_type',jsonb_typeof(detail),'created_at',created_at) ORDER BY id) FROM sys_operation_log WHERE target_id IN (94001, 9001, 93001)),
  'employee', (SELECT json_agg(json_build_object('id',id,'employee_code',employee_code,'name',name,'is_deleted',is_deleted) ORDER BY id) FROM employee WHERE id = 90001),
  'employee_assignment', (SELECT json_agg(json_build_object('id',id,'employee_id',employee_id,'org_unit_id',org_unit_id,'position_id',position_id,'dept_name',dept_name,'is_primary',is_primary,'is_current',is_current,'status',status,'is_deleted',is_deleted) ORDER BY id) FROM employee_assignment WHERE id IN (91501, 91502)),
  'hse_org_unit', (SELECT json_agg(json_build_object('id',id,'org_code',org_code,'org_name',org_name,'is_deleted',is_deleted) ORDER BY id) FROM hse_org_unit WHERE id = 91001),
  'file_records', (SELECT json_agg(json_build_object('id',id,'filename',filename,'original_name',original_name,'filepath',filepath,'size',size,'uploaded_by',uploaded_by,'file_type',file_type,'module_type',module_type,'status',status,'metadata',metadata) ORDER BY id) FROM file_records WHERE id = 92001),
  'import_logs', (SELECT json_agg(json_build_object('id',id,'file_record_id',file_record_id,'job_id',job_id,'module_type',module_type,'data_period',data_period,'target_table',target_table,'total_rows',total_rows,'inserted_rows',inserted_rows,'updated_rows',updated_rows,'skipped_rows',skipped_rows,'error_count',error_count,'status',status,'operator',operator,'error_details',error_details) ORDER BY id) FROM import_logs WHERE id = 93001),
  'hazards', (SELECT json_agg(json_build_object('id',id,'no',no,'description',description,'status',status,'remark',remark,'is_deleted',is_deleted,'sync_revision',sync_revision,'risk_level',risk_level,'hazard_type',hazard_type) ORDER BY id) FROM hazards WHERE id = 94001),
  'grid_inspection_records', (SELECT json_agg(json_build_object('id',id,'area_team',area_team,'personnel_name',personnel_name,'violation_behavior',violation_behavior,'inspection_date',inspection_date,'sync_revision',sync_revision,'grid_id',grid_id,'client_token',client_token) ORDER BY id) FROM grid_inspection_records WHERE id = 95001)
);
"@ 'CAPTURE AFTER'
    $after | Set-Content -LiteralPath (Join-Path $OutputDir 'after-snapshot.json') -Encoding UTF8
    $b = $before | ConvertFrom-Json
    $a = $after | ConvertFrom-Json

    Check 'historical_rows_preserved' ($a.rowCounts.sys_operation_log -ge 3 -and $a.rowCounts.employee -ge 1 -and $a.rowCounts.employee_assignment -ge 2 -and $a.rowCounts.file_records -ge 1 -and $a.rowCounts.import_logs -ge 1 -and $a.rowCounts.hazards -ge 1 -and $a.rowCounts.grid_inspection_records -ge 1) ("counts=" + ($a.rowCounts | ConvertTo-Json -Compress))
    Check 'oplog_columns_backfilled' ($a.sys_operation_log.Count -eq 3 -and $a.sys_operation_log[0].username -eq 'legacy_admin' -and $a.sys_operation_log[0].action -eq '新增' -and $a.sys_operation_log[0].operator -eq 'legacy_admin' -and $a.sys_operation_log[0].detail_type -eq 'object' -and $a.sys_operation_log[1].detail.oldField -eq '保留JSON' -and $a.sys_operation_log[2].username -eq 'unknown') "old audit rows preserved and normalized"
    Check 'employee_and_assignment_preserved' ($a.employee[0].employee_code -eq 'LEGACY-EMP-90001' -and $a.employee_assignment.Count -eq 2 -and $a.employee_assignment[0].org_unit_id -eq 91001 -and $a.employee_assignment[0].is_current -eq $true -and $a.employee_assignment[1].is_current -eq $false) "employee 90001 + assignment 91501/91502 intact"
    Check 'hse_org_unit_preserved' ($a.hse_org_unit[0].org_code -eq 'LEGACY-ORG-91001') "org 91001 intact"
    Check 'file_records_upgraded' ($a.file_records[0].filename -eq 'legacy-import.xlsx' -and $a.file_records[0].uploaded_by -eq 'legacy_admin' -and $null -ne $a.file_records[0].PSObject.Properties['file_type'] -and $null -ne $a.file_records[0].PSObject.Properties['module_type']) "file_records row remains + compatibility columns added"
    Check 'import_logs_upgraded' ($a.import_logs[0].module_type -eq 'hazards' -and $a.import_logs[0].status -eq 'completed' -and $a.import_logs[0].total_rows -eq 12 -and $null -ne $a.import_logs[0].job_id -and $null -ne $a.import_logs[0].target_table) "import_logs row remains + missing columns added"
    Check 'hazards_upgraded' ($a.hazards[0].description -eq '历史隐患：垃圾清运不及时' -and $a.hazards[0].remark -eq '升级夹具历史行' -and $a.hazards[0].sync_revision -eq 1) "hazards row remains + sync_revision=1"
    Check 'grid_upgraded' ($a.grid_inspection_records[0].personnel_name -eq '历史检查员甲' -and $a.grid_inspection_records[0].sync_revision -eq 1) "grid row remains + sync_revision=1"

    # 关键列/索引/约束存在性
    $cols = Invoke-Psql $DatabaseName "SELECT json_build_object(
      'sys_operation_log', (SELECT json_agg(column_name ORDER BY column_name) FROM information_schema.columns WHERE table_schema='public' AND table_name='sys_operation_log'),
      'file_records', (SELECT json_agg(column_name ORDER BY column_name) FROM information_schema.columns WHERE table_schema='public' AND table_name='file_records'),
      'import_logs', (SELECT json_agg(column_name ORDER BY column_name) FROM information_schema.columns WHERE table_schema='public' AND table_name='import_logs'),
      'employee_assignment', (SELECT json_agg(column_name ORDER BY column_name) FROM information_schema.columns WHERE table_schema='public' AND table_name='employee_assignment'),
      'hazards', (SELECT json_agg(column_name ORDER BY column_name) FROM information_schema.columns WHERE table_schema='public' AND table_name='hazards'),
      'grid_inspection_records', (SELECT json_agg(column_name ORDER BY column_name) FROM information_schema.columns WHERE table_schema='public' AND table_name='grid_inspection_records'),
      'sys_operation_log_idx', (SELECT json_agg(indexname ORDER BY indexname) FROM pg_indexes WHERE schemaname='public' AND tablename='sys_operation_log'),
      'import_logs_idx', (SELECT json_agg(indexname ORDER BY indexname) FROM pg_indexes WHERE schemaname='public' AND tablename='import_logs'),
      'employee_assignment_idx', (SELECT json_agg(indexname ORDER BY indexname) FROM pg_indexes WHERE schemaname='public' AND tablename='employee_assignment')
    );" 'CAPTURE COLUMNS/INDEXES'
    $cols | Set-Content -LiteralPath (Join-Path $OutputDir 'columns-indexes.json') -Encoding UTF8
    $c = $cols | ConvertFrom-Json
    $needCols = @{
      sys_operation_log = @('user_id','username','action','module','description','ip_address','user_agent','status_code','detail','created_at','target_id','target_type','operator','ip');
      file_records = @('file_type','module_type','data_period','file_hash','status','import_job_id','metadata');
      import_logs = @('file_record_id','job_id','module_type','data_period','target_table','total_rows','inserted_rows','updated_rows','skipped_rows','error_count','status','started_at','finished_at','operator','error_details','created_at');
      employee_assignment = @('dept_name','employee_id','org_unit_id','position_id','is_primary','is_current','status','start_date','end_date','is_deleted');
      hazards = @('sync_revision','risk_level','hazard_type','rectification','review_date','is_deleted');
      grid_inspection_records = @('sync_revision','grid_id','client_token','submission_fingerprint')
    }
    foreach ($t in $needCols.Keys) {
      $missing = @($needCols[$t] | Where-Object { $_ -notin @($c.$t) })
      Check "columns_$t" ($missing.Count -eq 0) $(if ($missing.Count -eq 0) { 'all expected columns present' } else { 'missing=' + ($missing -join ',') })
    }
    $needIdx = @{
      sys_operation_log = @('idx_operation_log_user_id','idx_operation_log_module','idx_operation_log_action','idx_operation_log_created_at','idx_operation_log_user_action');
      import_logs = @('idx_import_logs_job_id','idx_import_logs_module_type','idx_import_logs_data_period','idx_import_logs_status','idx_import_logs_file_record_id');
      employee_assignment = @('idx_emp_assign_employee','idx_emp_assign_org','idx_emp_assign_current','uk_emp_assign_primary')
    }
    foreach ($t in @('sys_operation_log','import_logs','employee_assignment')) {
      $missingIdx = @($needIdx[$t] | Where-Object { $_ -notin @($c."${t}_idx") })
      Check "indexes_$t" ($missingIdx.Count -eq 0) $(if ($missingIdx.Count -eq 0) { 'all expected indexes present' } else { 'missing=' + ($missingIdx -join ',') })
    }

    # ---- 3. 幂等重复执行：重复执行核心升级 SQL，结构指纹与历史数据保持不变 ----
    function Get-Fingerprint([string]$Db) {
      return Invoke-Psql $Db "SELECT md5(string_agg(x, E'\n' ORDER BY x)) FROM (
        SELECT 'col|'||table_name||'|'||column_name||'|'||data_type||'|'||coalesce(character_maximum_length::text,'')||'|'||is_nullable||'|'||coalesce(column_default,'') AS x
          FROM information_schema.columns WHERE table_schema='public'
        UNION ALL
        SELECT 'idx|'||tablename||'|'||indexname||'|'||indexdef FROM pg_indexes WHERE schemaname='public'
        UNION ALL
        SELECT 'view|'||viewname||'|'||coalesce(definition,'') FROM pg_views WHERE schemaname='public'
      ) s;" 'SCHEMA FINGERPRINT'
    }
    $fpBefore = Get-Fingerprint $DatabaseName
    $repeatSqls = @(
      'sql\unified_schema.sql',
      'server\db\migrations\006_r04_dual_deploy_audit_table.sql',
      'server\db\migrations\011_legacy_core_schema.sql',
      'server\db\migrations\012_runtime_module_tables.sql'
    )
    $m013 = Join-Path $RepoRoot 'server\db\migrations\013_legacy_schema_upgrade_compat.sql'
    if (Test-Path -LiteralPath $m013) { $repeatSqls += 'server\db\migrations\013_legacy_schema_upgrade_compat.sql' }
    foreach ($rel in $repeatSqls) {
      Invoke-Psql $DatabaseName (Join-Path $RepoRoot $rel) "REPEAT $rel" -File | Out-Null
    }
    $repeatRunner = Join-Path $RepoRoot 'server\db\migrations\run-migrations.cjs'
    $env:DB_HOST = $PgHost; $env:DB_PORT = [string]$Port; $env:DB_USER = $PgUser; $env:DB_PASSWORD = ''; $env:DB_NAME = $DatabaseName; $env:MIGRATION_DB_NAME = $DatabaseName; $env:NODE_ENV = 'test'
    $rrOut = & node $repeatRunner --up 2>&1
    $rrCode = $LASTEXITCODE
    $rrOut | Set-Content -LiteralPath (Join-Path $OutputDir 'migration-runner-repeat.log') -Encoding UTF8
    Check 'migration_runner_repeat_exit0' ($rrCode -eq 0) "run-migrations.cjs --up repeat exit=$rrCode"
    $fpAfter = Get-Fingerprint $DatabaseName
    $fpBefore | Set-Content -LiteralPath (Join-Path $OutputDir 'schema-fingerprint-before-repeat.txt') -Encoding UTF8
    $fpAfter | Set-Content -LiteralPath (Join-Path $OutputDir 'schema-fingerprint-after-repeat.txt') -Encoding UTF8
    Check 'schema_fingerprint_stable_after_repeat' ($fpBefore -eq $fpAfter) "before=$fpBefore after=$fpAfter"

    $afterRepeat = Invoke-Psql $DatabaseName @"
SELECT json_build_object(
  'rowCounts', json_build_object(
    'sys_operation_log', (SELECT count(*) FROM sys_operation_log),
    'employee', (SELECT count(*) FROM employee),
    'employee_assignment', (SELECT count(*) FROM employee_assignment),
    'hse_org_unit', (SELECT count(*) FROM hse_org_unit),
    'file_records', (SELECT count(*) FROM file_records),
    'import_logs', (SELECT count(*) FROM import_logs),
    'hazards', (SELECT count(*) FROM hazards),
    'grid_inspection_records', (SELECT count(*) FROM grid_inspection_records)
  ),
  'fixtureData', json_build_object(
    'oplog', (SELECT json_agg(json_build_object('id',id,'username',username,'operator',operator,'action',action,'module',module,'detail',detail) ORDER BY id) FROM sys_operation_log WHERE target_id IN (94001,9001,93001)),
    'employee', (SELECT json_agg(json_build_object('id',id,'employee_code',employee_code,'name',name) ORDER BY id) FROM employee WHERE id=90001),
    'assignment', (SELECT json_agg(json_build_object('id',id,'employee_id',employee_id,'org_unit_id',org_unit_id,'dept_name',dept_name,'is_current',is_current) ORDER BY id) FROM employee_assignment WHERE id IN (91501,91502)),
    'file_records', (SELECT json_agg(json_build_object('id',id,'filename',filename,'original_name',original_name,'uploaded_by',uploaded_by,'module_type',module_type) ORDER BY id) FROM file_records WHERE id=92001),
    'import_logs', (SELECT json_agg(json_build_object('id',id,'module_type',module_type,'status',status,'total_rows',total_rows,'target_table',target_table) ORDER BY id) FROM import_logs WHERE id=93001),
    'hazards', (SELECT json_agg(json_build_object('id',id,'description',description,'status',status,'sync_revision',sync_revision) ORDER BY id) FROM hazards WHERE id=94001),
    'grid', (SELECT json_agg(json_build_object('id',id,'personnel_name',personnel_name,'sync_revision',sync_revision) ORDER BY id) FROM grid_inspection_records WHERE id=95001)
  )
);
"@ 'CAPTURE AFTER REPEAT'
    $afterRepeat | Set-Content -LiteralPath (Join-Path $OutputDir 'after-repeat-snapshot.json') -Encoding UTF8
    $ar = $afterRepeat | ConvertFrom-Json
    Check 'repeat_counts_preserved' ($ar.rowCounts.sys_operation_log -eq $a.rowCounts.sys_operation_log -and $ar.rowCounts.employee -eq $a.rowCounts.employee -and $ar.rowCounts.file_records -eq $a.rowCounts.file_records -and $ar.rowCounts.import_logs -eq $a.rowCounts.import_logs -and $ar.rowCounts.hazards -eq $a.rowCounts.hazards -and $ar.rowCounts.grid_inspection_records -eq $a.rowCounts.grid_inspection_records) ("beforeRepeat=" + ($a.rowCounts | ConvertTo-Json -Compress) + " afterRepeat=" + ($ar.rowCounts | ConvertTo-Json -Compress))
    Check 'repeat_fixture_data_preserved' ($ar.fixtureData.file_records[0].filename -eq 'legacy-import.xlsx' -and $ar.fixtureData.import_logs[0].module_type -eq 'hazards' -and $ar.fixtureData.hazards[0].sync_revision -eq 1 -and $ar.fixtureData.grid[0].sync_revision -eq 1 -and $ar.fixtureData.employee[0].employee_code -eq 'LEGACY-EMP-90001' -and $ar.fixtureData.assignment.Count -eq 2) "fixture business rows unchanged after repeat"
  } else {
    # 记录失败时数据库仍存在（便于取证）与 bootstrap 最后日志
    Log 'bootstrap failed; see bootstrap-on-legacy.log'
    $failures.Add("bootstrap_on_legacy_exit :: exit=$bootCode; see $bootLog")
  }
} catch {
  $e = $_
  Log "EXCEPTION: $($e.Exception.Message)"
  $failures.Add("EXCEPTION: $($e.Exception.Message)")
} finally {
  $sw.Stop()
  $passed = $failures.Count -eq 0
  $result = [pscustomobject]@{
    database = $DatabaseName
    mode = 'legacy-fixture-upgrade'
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
