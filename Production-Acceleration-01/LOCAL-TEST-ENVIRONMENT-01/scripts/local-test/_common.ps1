#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$Root = if ($env:HSE_LOCAL_TEST_ROOT) { $env:HSE_LOCAL_TEST_ROOT } else { 'F:\hse-local-test' }
$Candidate = if ($env:HSE_CANDIDATE_WORKTREE) { $env:HSE_CANDIDATE_WORKTREE } else { 'F:\hse-production-acceleration-01\worktrees\candidate' }
$PgBin = if ($env:HSE_PG_BIN) { $env:HSE_PG_BIN } else { 'D:\PostgreSQL\17\bin' }
$PgPort = 55436
$PgDb = 'test_hse_local_01'
$BackendPort = 15872
$Paths = @{
  PgData = Join-Path $Root 'pgdata'
  Logs = Join-Path $Root 'logs'
  Tmp = Join-Path $Root 'tmp'
  Fixtures = Join-Path $Candidate 'scripts\local-test\fixtures'
  Sql = Join-Path $Candidate 'scripts\local-test\sql'
  Server = Join-Path $Candidate 'server'
  Frontend = Join-Path $Candidate '安全看板vben'
  Psql = Join-Path $PgBin 'psql.exe'
  PgCtl = Join-Path $PgBin 'pg_ctl.exe'
  InitDb = Join-Path $PgBin 'initdb.exe'
  Createdb = Join-Path $PgBin 'createdb.exe'
  Dropdb = Join-Path $PgBin 'dropdb.exe'
}
function Assert-IsolatedTarget {
  if ($PgPort -eq 5432) { throw '拒绝使用默认 5432 端口' }
  if ($PgDb -notmatch '^test_[a-zA-Z0-9_]+$' -or $PgDb -match 'safety_dashboard') { throw "拒绝非隔离测试库: $PgDb" }
  if ($Root -eq 'G:\hse-dashboard' -or $Root -eq 'G:\hse-local-test') { throw '拒绝在工作/生产目录根下操作' }
}
function Initialize-Dirs { foreach ($d in @($Root,$Paths.Logs,$Paths.Tmp)) { New-Item -ItemType Directory -Force -Path $d | Out-Null } }
function Set-PgEnv {
  $env:DB_HOST='127.0.0.1'; $env:DB_PORT="$PgPort"; $env:DB_USER='postgres'; $env:DB_NAME=$PgDb; $env:DB_DATABASE=$PgDb
  $env:R03_TEST_PG_HOST='127.0.0.1'; $env:R03_TEST_PG_PORT="$PgPort"; $env:R03_TEST_PG_DBNAME=$PgDb
  Remove-Item Env:DB_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  $env:TEMP=$Paths.Tmp; $env:TMP=$Paths.Tmp
}
function Assert-PgRunning {
  & $Paths.Psql -h 127.0.0.1 -p $PgPort -U postgres -d $PgDb -Atqc 'SELECT 1' *> $null
  if ($LASTEXITCODE -ne 0) { throw "隔离 PostgreSQL 未运行 (127.0.0.1:$PgPort/$PgDb)" }
}
function Start-IsolatedPg {
  Assert-IsolatedTarget
  Initialize-Dirs
  if (!(Test-Path $Paths.PgData)) { throw "pgdata 不存在，请先执行 01-bootstrap-postgres.ps1（禁止自动覆盖已有数据目录）" }
  $listen = Get-NetTCPConnection -State Listen -LocalPort $PgPort -ErrorAction SilentlyContinue
  if ($listen) { return }
  $arg = "-D `"$($Paths.PgData)`" -l `"$($Paths.Logs)\postgres.log`" -o `"-p $PgPort -h 127.0.0.1`" start"
  $p = Start-Process -FilePath $Paths.PgCtl -ArgumentList $arg -RedirectStandardOutput (Join-Path $Paths.Logs 'pg-start.out.log') -RedirectStandardError (Join-Path $Paths.Logs 'pg-start.err.log') -PassThru -WindowStyle Hidden
  $p.WaitForExit(15000) | Out-Null
  Start-Sleep -Seconds 2
  Assert-PgRunning
}
function Stop-IsolatedPg {
  Assert-IsolatedTarget
  if (Test-Path $Paths.PgData) { & $Paths.PgCtl -D $Paths.PgData -m fast stop *> $null }
}
