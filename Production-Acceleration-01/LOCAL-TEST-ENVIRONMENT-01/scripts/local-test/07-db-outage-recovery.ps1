#Requires -Version 7.0
# 数据库断开恢复专项：停止隔离 PG -> 验证 Worker 进程存活且健康检查为 unhealthy -> 重启 PG -> 等待自动恢复 healthy。
. "$PSScriptRoot\_common.ps1"
Assert-IsolatedTarget
Set-PgEnv
Start-IsolatedPg
$env:OUTBOX_HEARTBEAT_FILE=(Join-Path $Paths.Logs 'outbox-heartbeat.json')
$env:OUTBOX_HEARTBEAT_MAX_AGE_MS='9000'
$wpidFile=Join-Path $Paths.Logs 'worker.pid'
if(!(Test-Path $wpidFile)){ throw '未找到 worker.pid，请先执行 04-start-worker.ps1' }
$wpid=[int](Get-Content $wpidFile)
if(!(Get-Process -Id $wpid -ErrorAction SilentlyContinue)){ throw "Worker 未运行 pid=$wpid" }
Stop-IsolatedPg
Start-Sleep -Seconds 10
if(!(Get-Process -Id $wpid -ErrorAction SilentlyContinue)){ throw 'DB 停止后 Worker 进程退出（缺陷未修复）' }
node "$($Paths.Server)\scripts\outbox-worker-healthcheck.cjs" *> (Join-Path $Paths.Logs 'worker-health-db-down.log')
$down=$LASTEXITCODE
if($down -eq 0){ throw 'DB 停止后健康检查仍返回 healthy（不符合预期）' }
Start-IsolatedPg
$ok=$false
for($i=0;$i -lt 30;$i++){ Start-Sleep -Seconds 2; node "$($Paths.Server)\scripts\outbox-worker-healthcheck.cjs" *> (Join-Path $Paths.Logs 'worker-health-db-restored.log'); if($LASTEXITCODE -eq 0){$ok=$true;break} }
if(!$ok){ throw 'DB 恢复后 Worker 未恢复 healthy' }
"OK: worker survived DB outage (healthcheck exit=$down while down) and recovered healthy after PG restart"
