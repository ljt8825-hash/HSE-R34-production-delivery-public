#Requires -Version 7.0
# 快速验证 Worker 健康检查与 Outbox 消费证据（不连接任何外部飞书/生产环境）。
. "$PSScriptRoot\_common.ps1"
Assert-IsolatedTarget
Set-PgEnv
$env:OUTBOX_HEARTBEAT_FILE=(Join-Path $Paths.Logs 'outbox-heartbeat.json')
$env:OUTBOX_HEARTBEAT_MAX_AGE_MS='9000'
node "$($Paths.Server)\scripts\outbox-worker-healthcheck.cjs"
if($LASTEXITCODE -ne 0){ throw "Worker 健康检查失败 exit=$LASTEXITCODE" }
& $Paths.Psql -h 127.0.0.1 -p $PgPort -U postgres -d $PgDb -c "SELECT status, count(*) FROM public.pg_sync_outbox GROUP BY status ORDER BY status; SELECT pg_table, pg_id, feishu_record_id, sync_status FROM public.external_record_map ORDER BY pg_id;"
if($LASTEXITCODE -ne 0){ throw 'PostgreSQL 查询失败' }
