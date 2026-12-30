#requires -Version 5.1
<#
.SYNOPSIS
  HSE 本机隔离测试数据库正式初始化入口（HSE-LOCAL-TEST-ENVIRONMENT-02 / Task D）。

.DESCRIPTION
  仅允许连接 127.0.0.1 的非默认端口隔离测试库（数据库名必须匹配 ^test_[A-Za-z0-9_]+$）。
  按固定顺序执行仓库正式基础 SQL、部门/组织/员工正式迁移链、各业务模块正式迁移 SQL、
  正式版本迁移 runner（server/db/migrations/run-migrations.cjs --up，含 001..012）、
  经显式授权的培训表结构迁移 CLI（server/migrate-training-schema.js）、
  仓库 pending-approval 中幂等候选结构 SQL（仅本地隔离测试库应用，生产仍需独立审批）以及
  最小合成 QA 夹具 SQL（server/scripts/local-test-seed.sql）。
  任一步骤 SQL/命令失败立即非零退出并输出失败文件/语句；不使用任何 shim SQL 替代正式表结构。

.PARAMETER DatabaseName
  隔离测试数据库名，必须匹配 ^test_[A-Za-z0-9_]+$，例如 test_hse_local_01。

.PARAMETER Reset
  仅对通过校验的隔离测试库执行 DROP DATABASE (FORCE) 后重建空白库；禁止用于生产库名。

.PARAMETER LogDirectory
  步骤原始日志目录（默认 F:\hse-local-test\logs\bootstrap）。
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$DatabaseName,

  [string]$PgHost = '127.0.0.1',
  [int]$Port = 0,
  [string]$User = '',
  [string]$Password = '',
  [string]$PsqlPath = '',
  [string]$NodePath = 'node',
  [switch]$Reset,
  [switch]$SkipTrainingSchemaMigration,
  [string]$LogDirectory = ''
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

function Fail([string]$Message) {
  Write-Host "[local-test-bootstrap] ERROR: $Message" -ForegroundColor Red
  exit 1
}

# ---------- 1. 安全护栏：仅 127.0.0.1 + 非默认端口 + test_* 隔离库 ----------
if ($PgHost -ne '127.0.0.1') { Fail "仅允许连接 127.0.0.1，拒绝 host=$PgHost" }
if ($Port -eq 0) {
  if ($env:DB_PORT) { $Port = [int]$env:DB_PORT } else { $Port = 55436 }
}
if ($Port -lt 1024 -or $Port -gt 65535 -or $Port -eq 5432) {
  Fail "仅允许隔离测试端口（1024-65535 且非 5432），拒绝 port=$Port"
}
if ([string]::IsNullOrWhiteSpace($DatabaseName) -or $DatabaseName -notmatch '^test_[A-Za-z0-9_]+$' -or $DatabaseName.Length -gt 63) {
  Fail "数据库名必须匹配 ^test_[A-Za-z0-9_]+$ 且不超过 63 字符，拒绝 database=$DatabaseName"
}
$forbiddenNames = @('test_safety_dashboard', 'test_prod', 'safety_dashboard', 'safety_dashboard_dev', 'safety_dashboard_prod', 'postgres', 'template0', 'template1')
if ($forbiddenNames -contains $DatabaseName.ToLowerInvariant()) {
  Fail "拒绝默认/生产保留数据库名：$DatabaseName"
}
if ([string]::IsNullOrWhiteSpace($User)) {
  if ($env:DB_USER) { $User = $env:DB_USER } else { $User = 'postgres' }
}
if ([string]::IsNullOrWhiteSpace($Password) -and $env:DB_PASSWORD) { $Password = $env:DB_PASSWORD }
if ([string]::IsNullOrWhiteSpace($PsqlPath)) {
  if ($env:PSQL_PATH) { $PsqlPath = $env:PSQL_PATH } else { $PsqlPath = 'D:\PostgreSQL\17\bin\psql.exe' }
}
if (-not (Test-Path -LiteralPath $PsqlPath)) { Fail "找不到 psql：$PsqlPath（可通过 -PsqlPath 指定）" }

$RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot 'sql\unified_schema.sql'))) {
  Fail "脚本必须位于仓库 server/scripts 目录下；当前解析仓库根目录=$RepoRoot"
}
if ([string]::IsNullOrWhiteSpace($LogDirectory)) {
  if ($env:LOCAL_TEST_LOG_DIR) { $LogDirectory = Join-Path $env:LOCAL_TEST_LOG_DIR 'bootstrap' }
  else { $LogDirectory = 'F:\hse-local-test\logs\bootstrap' }
}
if (-not (Test-Path -LiteralPath $LogDirectory)) { New-Item -ItemType Directory -Path $LogDirectory -Force | Out-Null }

$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$LogFile = Join-Path $LogDirectory ("bootstrap-{0}-{1}.log" -f $DatabaseName, $Stamp)
$script:StepCount = 0
$script:StartTime = Get-Date

function Write-Log([string]$Line) {
  Add-Content -LiteralPath $LogFile -Value $Line -Encoding UTF8
  Write-Host $Line
}

# 清除可能误导的 PG* 环境，显式锁定连接参数（不打印密码）
$env:PGHOST = $PgHost
$env:PGPORT = [string]$Port
$env:PGUSER = $User
$env:PGCONNECT_TIMEOUT = '10'
$env:PGCLIENTENCODING = 'UTF8'
if ($Password) { $env:PGPASSWORD = $Password } else { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }

Write-Log "================================================================================"
Write-Log "[local-test-bootstrap] start $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
Write-Log "[local-test-bootstrap] repo=$RepoRoot"
Write-Log "[local-test-bootstrap] target=postgresql://$PgHost`:$Port/$DatabaseName user=$User"
Write-Log "[local-test-bootstrap] log=$LogFile"

# ---------- 2. 创建/重置隔离测试数据库 ----------
function Invoke-Psql([string]$Db, [string]$Sql, [string]$Label) {
  $out = & $PsqlPath -w -h $PgHost -p $Port -U $User -d $Db -v ON_ERROR_STOP=1 -X -q -c $Sql 2>&1
  $code = $LASTEXITCODE
  if ($out) { $out | ForEach-Object { Write-Log "  $_" } }
  if ($code -ne 0) { Fail "$Label 失败 (exit=$code): $Sql" }
}

$exists = (& $PsqlPath -w -h $PgHost -p $Port -U $User -d postgres -v ON_ERROR_STOP=1 -X -Atqc "SELECT 1 FROM pg_database WHERE datname='$DatabaseName'" 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { Fail "无法连接 PostgreSQL 维护库 postgres（exit=$LASTEXITCODE）" }
if ($exists -eq '1') {
  if ($Reset) {
    Write-Log "[reset] 重置隔离测试库 $DatabaseName（DROP DATABASE WITH (FORCE)）"
    Invoke-Psql 'postgres' "DROP DATABASE IF EXISTS `"$DatabaseName`" WITH (FORCE);" 'DROP DATABASE'
    Invoke-Psql 'postgres' "CREATE DATABASE `"$DatabaseName`" ENCODING 'UTF8' TEMPLATE template0;" 'CREATE DATABASE'
  } else {
    Write-Log "[db] 目标测试库已存在，非 Reset 模式：将执行幂等迁移步骤（不删除已有库）"
  }
} else {
  Write-Log "[db] 新建空白隔离测试库 $DatabaseName"
  Invoke-Psql 'postgres' "CREATE DATABASE `"$DatabaseName`" ENCODING 'UTF8' TEMPLATE template0;" 'CREATE DATABASE'
}

# 运行时强制断言：当前连接库名必须等于目标测试库，且为 test_*；不是则立即中止
$currentDb = (& $PsqlPath -w -h $PgHost -p $Port -U $User -d $DatabaseName -v ON_ERROR_STOP=1 -X -Atqc "SELECT current_database();" 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $currentDb -ne $DatabaseName -or $currentDb -notmatch '^test_[A-Za-z0-9_]+$') {
  Fail "当前数据库断言失败：current_database()=$currentDb，期望=$DatabaseName"
}
Write-Log "[guard] current_database()=$currentDb 已校验；所有连接固定为 127.0.0.1:$Port"

# 本机初始化账本（独立 schema，不污染 public 正式业务结构；记录已应用基础 SQL 的路径+sha256）
Invoke-Psql $DatabaseName "CREATE SCHEMA IF NOT EXISTS local_test_meta; CREATE TABLE IF NOT EXISTS local_test_meta.bootstrap_ledger (file_path TEXT PRIMARY KEY, sha256 TEXT NOT NULL, database_name TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW());" '初始化 bootstrap ledger'

# ---------- 3. 正式基础 SQL 与业务模块迁移（按依赖顺序） ----------
# 说明：全部来自仓库正式 SQL（非 shim）。顺序依据：统一/认证底座 → 员工主数据（v59..v68）
# → 组织中心（v68）→ 基础主数据（v69）→ 员工任职模型（sprint5_6）→ 视图修复 → 各业务模块
# → 正式版本迁移 runner（001..011）→ 培训表结构正式迁移 CLI。
$PreMigrationSql = @(
  'sql\auth_schema.sql',
  'sql\unified_schema.sql',
  'sql\migrate_rbac.sql',
  'sql\migrate_workflow.sql',
  'sql\migrate_notifications.sql',
  'sql\migrate_emergency_objectives.sql',
  'sql\v2_document_tables.sql',
  'server\sql\hse_employee_master_v59_migration.sql',
  'server\sql\hse_employee_master_v60_hardening.sql',
  'server\sql\hse_employee_master_v61_extension.sql',
  'server\sql\hse_employee_master_v62_extension.sql',
  'server\sql\hse_employee_master_v63_extension.sql',
  'server\sql\hse_employee_master_v64_extension.sql',
  'server\sql\hse_employee_master_v65_extension.sql',
  'server\sql\hse_employee_master_v66_extension.sql',
  'server\sql\hse_employee_master_v67_extension.sql',
  'server\sql\hse_employee_master_v68_extension.sql',
  'server\sql\hse_org_center_v68_migration.sql',
  'server\sql\hse_org_center_v68_init_data.sql',
  'server\sql\hse_base_data_v69_migration.sql',
  'server\sql\hse_base_data_v69_init_data.sql',
  'server\sql\sprint5_6_employee_master_migration.sql',
  'server\sql\_130_employee_assignment_dept_name.sql',
  'server\sql\hse_fix_v_employee_org_full.sql',
  'server\sql\_93_view_hardening_run.sql',
  'server\sql\hse_core_v1_migration.sql',
  'server\sql\hse_chain_v42_migration.sql',
  'server\sql\hse_workflow_v43_migration.sql',
  'server\sql\hse_statistics_v50_migration.sql',
  'server\sql\hse_report_v52_migration.sql',
  'server\sql\hse_report_v53_migration.sql',
  'server\sql\hse_standard_v54_migration.sql',
  'server\sql\hse_standard_relation_v55_migration.sql',
  'server\sql\hse_standard_evaluation_ai_v56_migration.sql',
  'server\sql\hse_self_assessment_report_v57_migration.sql',
  'server\sql\hse_batch_import_v58_migration.sql',
  'server\sql\hse_import_tables_v69_patch.sql',
  'server\sql\hse_assessment_plan_migration.sql',
  'server\sql\sprint10d2_assessment_init.sql',
  'server\sql\sprint_assessment_rule_engine_tables.sql',
  'server\sql\sprint_assessment_auto_init.sql',
  'server\sql\sprint7_warning_center_migration.sql',
  'server\sql\sprint7c_warning_optimization_migration.sql',
  'server\sql\sprint11_1_p0_foundation_migration.sql',
  'server\sql\hse_todo_sources_migration.sql',
  'server\sql\hse_training_ledger_monthly_migration.sql',
  'server\sql\sprint_hse_untrained_migration.sql',
  'server\sql\sprint_resp_meeting_tables.sql',
  'server\sql\20260831_transfer_station_check_migration.sql',
  'server\sql\20260831_vehicle_check_record_migration.sql',
  'server\sql\vehicle_master_convergence.sql',
  'server\create_regulations_table.sql',
  'server\sql\regulations_v2_migration.sql',
  'server\sql\sprint6a_compatibility_views.sql'
)

function Invoke-SqlStep([string]$RelPath) {
  $full = Join-Path $RepoRoot $RelPath
  if (-not (Test-Path -LiteralPath $full)) { Fail "正式 SQL 文件不存在：$RelPath" }
  $script:StepCount++
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $full).Hash.ToLowerInvariant()
  $pathEsc = $RelPath.Replace("'", "''")
  $prevHash = (& $PsqlPath -w -h $PgHost -p $Port -U $User -d $DatabaseName -v ON_ERROR_STOP=1 -X -Atqc "SELECT sha256 FROM local_test_meta.bootstrap_ledger WHERE file_path='$pathEsc';" 2>&1 | Out-String).Trim()
  if ($LASTEXITCODE -ne 0) { Fail "读取 bootstrap ledger 失败：$RelPath" }
  if ($prevHash -eq $hash) {
    Write-Log ("[step {0:00}] SKIP  {1} (already applied, sha256={2})" -f $script:StepCount, $RelPath, $hash.Substring(0, 12))
    return
  }
  Write-Log ("[step {0:00}] BEGIN {1} (sha256={2})" -f $script:StepCount, $RelPath, $hash.Substring(0, 12))
  $out = & $PsqlPath -w -h $PgHost -p $Port -U $User -d $DatabaseName -v ON_ERROR_STOP=1 -X -q -f $full 2>&1
  $code = $LASTEXITCODE
  $sw.Stop()
  if ($out) { $out | ForEach-Object { Write-Log "  $_" } }
  if ($code -ne 0) {
    $errLines = ($out | Where-Object { $_ -match 'ERROR:|FATAL:' } | Select-Object -Last 3) -join ' | '
    Fail "SQL 执行失败（非零退出）：$RelPath exit=$code; $errLines"
  }
  Invoke-Psql $DatabaseName "INSERT INTO local_test_meta.bootstrap_ledger (file_path, sha256, database_name) VALUES ('$pathEsc', '$hash', '$DatabaseName') ON CONFLICT (file_path) DO UPDATE SET sha256 = EXCLUDED.sha256, database_name = EXCLUDED.database_name, applied_at = NOW();" '记录 bootstrap ledger'
  Write-Log ("[step {0:00}] OK    {1} ({2:N0} ms)" -f $script:StepCount, $RelPath, $sw.ElapsedMilliseconds)
}

foreach ($rel in $PreMigrationSql) { Invoke-SqlStep $rel }

# ---------- 4. 正式版本迁移 runner：001..012 ----------
$migrationRunner = Join-Path $RepoRoot 'server\db\migrations\run-migrations.cjs'
if (-not (Test-Path -LiteralPath $migrationRunner)) { Fail "迁移 runner 不存在：$migrationRunner" }
$script:StepCount++
$sw = [System.Diagnostics.Stopwatch]::StartNew()
Write-Log ("[step {0:00}] BEGIN server/db/migrations/run-migrations.cjs --up" -f $script:StepCount)
$savedEnv = @{ DB_HOST = $env:DB_HOST; DB_PORT = $env:DB_PORT; DB_USER = $env:DB_USER; DB_PASSWORD = $env:DB_PASSWORD; DB_NAME = $env:DB_NAME; MIGRATION_DB_NAME = $env:MIGRATION_DB_NAME; NODE_ENV = $env:NODE_ENV }
$env:DB_HOST = $PgHost
$env:DB_PORT = [string]$Port
$env:DB_USER = $User
$env:DB_PASSWORD = $Password
$env:DB_NAME = $DatabaseName
$env:MIGRATION_DB_NAME = $DatabaseName
$env:NODE_ENV = 'test'
$migOut = & $NodePath $migrationRunner --up 2>&1
$migCode = $LASTEXITCODE
$sw.Stop()
if ($migOut) { $migOut | ForEach-Object { Write-Log "  $_" } }
if ($migCode -ne 0) {
  $errLines = ($migOut | Where-Object { $_ -match 'ERROR|Error|FAIL|failed' } | Select-Object -Last 5) -join ' | '
  Fail "正式版本迁移失败：run-migrations.cjs --up exit=$migCode; $errLines"
}
Write-Log ("[step {0:00}] OK    run-migrations.cjs --up ({1:N0} ms)" -f $script:StepCount, $sw.ElapsedMilliseconds)

# ---------- 5. 培训表结构正式迁移 CLI（显式授权，仅目标测试库） ----------
if (-not $SkipTrainingSchemaMigration) {
  $trainingCli = Join-Path $RepoRoot 'server\migrate-training-schema.js'
  if (-not (Test-Path -LiteralPath $trainingCli)) { Fail "培训迁移 CLI 不存在：$trainingCli" }
  $script:StepCount++
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  Write-Log ("[step {0:00}] BEGIN server/migrate-training-schema.js --confirm-schema-ddl --target-db {1}" -f $script:StepCount, $DatabaseName)
  $env:HSE_TRAINING_DDL_AUTHORIZATION = 'HSE-TRAINING-DDL-AUTHORIZED-20261230-LOCALTS1'
  $trOut = & $NodePath $trainingCli --confirm-schema-ddl --target-db $DatabaseName 2>&1
  $trCode = $LASTEXITCODE
  $sw.Stop()
  if ($trOut) { $trOut | ForEach-Object { Write-Log "  $_" } }
  if ($trCode -ne 0) {
    $errLines = ($trOut | Where-Object { $_ -match 'ERROR|REJECTED|FATAL|失败' } | Select-Object -Last 4) -join ' | '
    Fail "培训表结构迁移失败 exit=$trCode; $errLines"
  }
  Write-Log ("[step {0:00}] OK    migrate-training-schema.js ({1:N0} ms)" -f $script:StepCount, $sw.ElapsedMilliseconds)
  Remove-Item Env:HSE_TRAINING_DDL_AUTHORIZATION -ErrorAction SilentlyContinue
}

# ---------- 6. 依赖 011/012 基础表的后置正式 SQL 与候选结构迁移 ----------
# pending-approval/*.sql 为仓库既有幂等候选结构 SQL（事故附属台账、检查隐患关联、考核 schema 漂移）；
# 仅在本地隔离 test_* 库验证，不代表已获生产执行审批。
$PostMigrationSql = @(
  'sql\sprint10_accident_core_columns.sql',
  'sql\sprint10_hazard_core_columns.sql',
  'sql\sprint10_sys_operation_log_columns.sql',
  'sql\sprint10_violation_records_source_type.sql',
  'server\sql\hse_accidents_reporter_id.sql',
  'server\sql\pending-approval\20261201_accident_closure_schema.sql',
  'server\sql\pending-approval\20261204_hazard_inspection_link.sql',
  'server\sql\pending-approval\20261229_accident_aux_tables.sql',
  'server\sql\pending-approval\20261229_sprint12_schema_drift.sql',
  'server\sql\pending-approval\20261229_sprint12_schema_drift_02_assessment_tables.sql',
  'server\sql\pending-approval\20261229_sprint13_assessment_deduction_dedup.sql',
  'server\sql\pending-approval\20261230_fix01_assessment_event_compensation.sql',
  'server\sql\sprint61_risk_profile_migration.sql',
  'server\scripts\local-test-seed.sql'
)
foreach ($rel in $PostMigrationSql) { Invoke-SqlStep $rel }

# 恢复环境变量（避免污染调用方进程）
foreach ($k in $savedEnv.Keys) {
  if ($null -eq $savedEnv[$k]) { Remove-Item "Env:$k" -ErrorAction SilentlyContinue } else { Set-Item "Env:$k" $savedEnv[$k] }
}

# ---------- 7. 最终结构指纹概览（用于验收对比，不替代测试） ----------
$swTotal = [int]((Get-Date) - $script:StartTime).TotalMilliseconds
$tableCount = (& $PsqlPath -w -h $PgHost -p $Port -U $User -d $DatabaseName -v ON_ERROR_STOP=1 -X -Atqc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" 2>&1 | Out-String).Trim()
$viewCount = (& $PsqlPath -w -h $PgHost -p $Port -U $User -d $DatabaseName -v ON_ERROR_STOP=1 -X -Atqc "SELECT count(*) FROM information_schema.views WHERE table_schema='public';" 2>&1 | Out-String).Trim()
Write-Log "[summary] steps=$($script:StepCount) database=$DatabaseName tables=$tableCount views=$viewCount elapsed_ms=$swTotal"
Write-Log "[local-test-bootstrap] DONE $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
exit 0
