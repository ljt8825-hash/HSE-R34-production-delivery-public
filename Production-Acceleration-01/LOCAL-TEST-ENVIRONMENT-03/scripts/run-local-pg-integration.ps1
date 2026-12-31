param(
  [string]$TemplateDatabase = 'test_hse_template_r2_01',
  [string]$PgHost = '127.0.0.1',
  [int]$Port = 55436,
  [string]$User = 'postgres',
  [string]$PgBin = 'D:\PostgreSQL\17\bin',
  [string]$OutputDir = 'F:\hse-local-test\logs\r2-full',
  [string[]]$Suite = @()
)

# HSE-LOCAL-TEST-ENVIRONMENT-02：普通 PostgreSQL 集成套件可重复执行器
# 安全护栏：仅 127.0.0.1、非 5432 端口、仅 test_* 库名、仅从 test_* 模板克隆。
# 每个套件独立全新克隆库（避免前一套件 DROP/清理污染后一套件），结束后保留库供复核（不删除）。
$ErrorActionPreference = 'Stop'
if ($PgHost -ne '127.0.0.1') { throw '仅允许连接 127.0.0.1 隔离测试 PostgreSQL' }
if ($Port -eq 5432 -or $Port -lt 1024 -or $Port -gt 65535) { throw '端口必须为隔离测试端口（非 5432）' }
if ($TemplateDatabase -notmatch '^test_[A-Za-z0-9_]+$') { throw '模板库名必须为 test_*' }

$Psql = Join-Path $PgBin 'psql.exe'
if (-not (Test-Path $Psql)) { throw "找不到 psql: $Psql" }
$ServerRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$RepoRoot = (Resolve-Path (Join-Path $ServerRoot '..')).Path
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $OutputDir 'raw') | Out-Null

# 测试文件 → 显式授权隔离数据库映射（与各测试文件内 REQUIRED_DB / EXPECTED_DB / DB_NAME 默认值一致）
$DbMap = @{
  '__tests__/hazardProductionScope.integration.test.js' = 'test_hse_integration_blocker_01'
  '__tests__/legacy-hazard-read-permission-closure.test.js' = 'test_hse_integration_blocker_01'
  '__tests__/accidentInvestigationCloseGuard02.integration.test.js' = 'test_hse_integration_blocker_01'
  '__tests__/identity-no-name-inference.pg.integration.test.js' = 'test_hse_p1_02_w1_01'
  '__tests__/writeValidationClosure.integration.test.js' = 'test_hse_fix_p1_write_01'
  '__tests__/inspectionHazardClosure03.integration.test.js' = 'test_hse_usa3_b'
  '__tests__/accidentUsability03C.integration.test.js' = 'test_hse_usa3_c'
  '__tests__/trainingUsability03A.integration.test.js' = 'test_hse_usa3_a'
  '__tests__/sprint04-mobile-v1.pg.integration.test.js' = 'test_sprint04_mobile_01'
  '__tests__/external-record-map-concurrency.integration.test.js' = 'test_w2prep_d_w2d01'
  '__tests__/accidentBusinessClosure.integration.test.js' = 'test_hse_business_integration_02'
  '__tests__/accidentFix01.integration.test.js' = 'test_hse_business_integration_02'
  '__tests__/riskMapBusinessClosure.integration.test.js' = 'test_hse_business_integration_02'
  '__tests__/specialInspectionBusinessClosure.integration.test.js' = 'test_hse_business_integration_02'
  '__tests__/specialInspectionFix01.integration.test.js' = 'test_hse_business_integration_02'
  '__tests__/trainingBusinessClosure.integration.test.js' = 'test_hse_business_integration_02'
  '__tests__/trainingFix01.integration.test.js' = 'test_hse_business_integration_02'
  '__tests__/firstReleaseE2E.pg.integration.test.js' = 'test_r3_first_release_e2e_01'
}
foreach ($n in 1,2,3,8,9,10,11,12,14,17,21,22) {
  $DbMap[('__tests__/w2b{0:D2}.pg.integration.test.js' -f $n)] = ('test_w2prep_b_w2b{0:D2}' -f $n)
}

function Get-TestFiles {
  if ($Suite.Count -gt 0) {
    return @($Suite | ForEach-Object { $_.Replace('\','/') })
  }
  $env:ALLOW_INTEGRATION_TESTS = 'true'
  $env:NODE_ENV = 'test'
  $env:DB_NAME = 'test_list_only'
  Push-Location $ServerRoot
  try {
    $list = & node node_modules\jest\bin\jest.js --config jest.integration.config.js --listTests 2>$null
  } finally { Pop-Location }
  return @($list | Where-Object { $_ -match '\.js$' } | ForEach-Object {
    $_.Substring($ServerRoot.Length + 1).Replace('\','/')
  } | Sort-Object -Unique)
}

function Invoke-PsqlScalar([string]$Sql) {
  $out = & $Psql -h $PgHost -p $Port -U $User -d postgres -v ON_ERROR_STOP=1 -Atc $Sql 2>&1
  if ($LASTEXITCODE -ne 0) { throw "psql 失败: $Sql => $out" }
  return ($out | Out-String).Trim()
}

function Get-SafeDbName([string]$rel) {
  if ($DbMap.ContainsKey($rel)) { $db = $DbMap[$rel] }
  else {
    $slug = ($rel -replace '[^A-Za-z0-9]+','_').Trim('_').ToLowerInvariant()
    $db = ('test_hse_it_' + $slug)
    if ($db.Length -gt 63) { $db = $db.Substring(0,63) }
  }
  if ($db -notmatch '^test_[A-Za-z0-9_]+$') { throw "非法测试库名: $db" }
  return $db
}

$files = Get-TestFiles
$results = @()
foreach ($rel in $files) {
  $db = Get-SafeDbName $rel
  $slug = ($rel -replace '[\\/\.]+','_')
  $outLog = Join-Path $OutputDir ('raw\' + $slug + '.out.log')
  $jsonLog = Join-Path $OutputDir ('raw\' + $slug + '.jest.json')
  $started = Get-Date
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  # 全新克隆：先终止残留连接再重建（仅允许 test_* 库）
  Invoke-PsqlScalar "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$db' AND pid <> pg_backend_pid();" | Out-Null
  Invoke-PsqlScalar "DROP DATABASE IF EXISTS `"$db`" WITH (FORCE);" | Out-Null
  Invoke-PsqlScalar "CREATE DATABASE `"$db`" TEMPLATE `"$TemplateDatabase`" OWNER `"$User`";" | Out-Null
  # 子进程环境
  $env:ALLOW_INTEGRATION_TESTS = 'true'
  $env:NODE_ENV = 'test'
  $env:DB_HOST = $PgHost
  $env:DB_PORT = "$Port"
  $env:DB_USER = $User
  $env:DB_PASSWORD = ''
  $env:DB_NAME = $db
  $env:DB_DATABASE = $db
  $env:TEST_DB_NAME = $db
  $env:R03_TEST_PG_DBNAME = $db
  Push-Location $ServerRoot
  try {
    & node node_modules\jest\bin\jest.js --config jest.integration.config.js --runTestsByPath $rel --runInBand --forceExit --json --outputFile $jsonLog *> $outLog
    $code = $LASTEXITCODE
  } catch {
    $code = 1
    Add-Content -Path $outLog -Value ("[RUNNER_EXCEPTION] " + $_.Exception.Message)
  } finally { Pop-Location }
  $sw.Stop()
  $total = $null; $passed = $null; $failed = $null; $pending = $null; $failedNames = @()
  if (Test-Path $jsonLog) {
    try {
      $j = Get-Content $jsonLog -Raw | ConvertFrom-Json
      $total = [int]$j.numTotalTests; $passed = [int]$j.numPassedTests; $failed = [int]$j.numFailedTests; $pending = [int]$j.numPendingTests
      $failedNames = @(foreach ($tr in $j.testResults) { foreach ($a in $tr.assertionResults) { if ($a.status -eq 'failed') { $a.title } } })
    } catch { $failedNames = @('JEST_JSON_PARSE_FAILED') }
  }
  $results += [pscustomobject]@{
    suite = $rel; database = $db; exitCode = $code; total = $total; passed = $passed; failed = $failed; pending = $pending
    startedAt = $started.ToString('o'); elapsedMs = [int]$sw.ElapsedMilliseconds
    outLog = $outLog; jestJson = $jsonLog; failedTests = $failedNames
  }
  $status = if ($code -eq 0 -and $failed -eq 0 -and $total -gt 0) { 'PASS' } elseif ($code -eq 0 -and $total -eq 0) { 'NO_TESTS' } else { 'FAIL' }
  Write-Output ("{0}`t{1}`t{2}/{3} failed={4}`t{5}ms`tdb={6}" -f $status,$rel,($passed),($total),($failed),([int]$sw.ElapsedMilliseconds),$db)
}

$summaryPath = Join-Path $OutputDir 'summary.json'
$results | ConvertTo-Json -Depth 6 | Set-Content -Encoding utf8 $summaryPath
$pass = @($results | Where-Object { $_.exitCode -eq 0 -and $_.failed -eq 0 -and $_.total -gt 0 }).Count
$fail = @($results | Where-Object { $_.exitCode -ne 0 -or $_.failed -gt 0 -or $_.total -eq 0 }).Count
Write-Output ("SUMMARY pass={0} fail={1} total={2} json={3}" -f $pass,$fail,$results.Count,$summaryPath)
if ($fail -gt 0) { exit 1 }
