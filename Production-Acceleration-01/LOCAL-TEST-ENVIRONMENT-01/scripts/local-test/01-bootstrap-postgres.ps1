#Requires -Version 7.0
# 首次建立隔离 PostgreSQL 集群（不会覆盖已有 pgdata）。需先设置环境变量 HSE_LOCAL_TEST_ROOT。
. "$PSScriptRoot\_common.ps1"
Assert-IsolatedTarget
Initialize-Dirs
if (Test-Path $Paths.PgData) { throw "已存在 $($Paths.PgData)，拒绝覆盖；如需重建请人工确认后手动处理" }
& $Paths.InitDb -D $Paths.PgData -U postgres -A trust -E UTF8 --locale=C *> (Join-Path $Paths.Logs 'initdb.log')
if ($LASTEXITCODE -ne 0) { throw "initdb 失败，查看 $($Paths.Logs)\initdb.log" }
Start-IsolatedPg
& $Paths.Createdb -h 127.0.0.1 -p $PgPort -U postgres $PgDb *> (Join-Path $Paths.Logs 'createdb.log')
if ($LASTEXITCODE -ne 0) { throw 'createdb 失败' }
"OK: isolated PostgreSQL started at 127.0.0.1:$PgPort, database=$PgDb, datadir=$($Paths.PgData)"
