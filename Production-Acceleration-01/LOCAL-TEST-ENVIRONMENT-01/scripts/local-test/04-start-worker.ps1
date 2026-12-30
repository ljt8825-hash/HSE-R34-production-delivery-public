#Requires -Version 7.0
# 启动真实 Outbox Worker 进程（本机 PG + 本地文件型飞书客户端桩，零外网）。
. "$PSScriptRoot\_common.ps1"
Assert-IsolatedTarget
Initialize-Dirs
Start-IsolatedPg
Set-PgEnv
$env:NODE_ENV='test'; $env:FEISHU_SYNC_ENABLED='true'; $env:FEISHU_SYNC_ENV='test'
$env:FEISHU_SYNC_ALLOWED_TARGETS='appPkg2local01:tblPkg2local01'
$env:FEISHU_OUTBOX_TARGET_MAP='{"activity":{"appToken":"appPkg2local01","tableId":"tblPkg2local01","searchField":"幂等键"}}'
$env:FEISHU_CLIENT_MODULE=(Join-Path $Paths.Fixtures 'mock-feishu-client.cjs')
$env:OUTBOX_FIELD_RESOLVER_MODULE=(Join-Path $Paths.Fixtures 'mock-field-resolver.cjs')
$env:LOCAL_FEISHU_STUB_DIR=$Root
$env:OUTBOX_HEARTBEAT_FILE=(Join-Path $Paths.Logs 'outbox-heartbeat.json')
$env:OUTBOX_POLL_MS='1000'; $env:OUTBOX_HEARTBEAT_INTERVAL_MS='1000'; $env:OUTBOX_BATCH_SIZE='5'
$env:OUTBOX_HEARTBEAT_MAX_AGE_MS='9000'
$out=Join-Path $Paths.Logs 'worker-loop.out.log'; $err=Join-Path $Paths.Logs 'worker-loop.err.log'
$p = Start-Process -FilePath 'node' -ArgumentList 'scripts\run-outbox-worker.cjs' -WorkingDirectory $Paths.Server -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
$p.Id | Set-Content (Join-Path $Paths.Logs 'worker.pid')
$ok=$false
for($i=0;$i -lt 20;$i++){ Start-Sleep -Milliseconds 500; node "$($Paths.Server)\scripts\outbox-worker-healthcheck.cjs" *> $null; if($LASTEXITCODE -eq 0){$ok=$true;break} }
if(!$ok){ throw "Worker 启动后健康检查未通过，pid=$($p.Id)，日志=$out / $err" }
"OK: worker pid=$($p.Id) healthcheck=0 heartbeat=$($env:OUTBOX_HEARTBEAT_FILE)"
