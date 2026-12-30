#Requires -Version 7.0
# 启动隔离 Express 后端（NODE_ENV=development 才会 listen；连接 127.0.0.1:55436/test_hse_local_01）。
. "$PSScriptRoot\_common.ps1"
Assert-IsolatedTarget
Initialize-Dirs
Start-IsolatedPg
Set-PgEnv
$env:NODE_ENV='development'; $env:PORT="$BackendPort"
$env:DB_PASSWORD='local-test-only-placeholder-not-a-secret'
$env:POSTGRES_PASSWORD='local-test-only-placeholder-not-a-secret'
$env:JWT_SECRET=('local-test-jwt-' + ('a'*52)); $env:JWT_REFRESH_SECRET=('local-test-refresh-' + ('b'*48)); $env:DATA_ENCRYPTION_KEY=('local-test-enc-' + ('c'*50))
$env:FEISHU_SYNC_ENABLED='false'; $env:CORS_ORIGINS="http://127.0.0.1:$BackendPort"
$out=Join-Path $Paths.Logs 'backend.dev.out.log'; $err=Join-Path $Paths.Logs 'backend.dev.err.log'
$p = Start-Process -FilePath 'node' -ArgumentList 'app.js' -WorkingDirectory $Paths.Server -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
$p.Id | Set-Content (Join-Path $Paths.Logs 'backend.pid')
$ok=$false
for($i=0;$i -lt 20;$i++){ Start-Sleep -Milliseconds 500; try { $r=Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$BackendPort/api/health" -TimeoutSec 2; if($r.StatusCode -eq 200){$ok=$true;break} } catch {} }
if(!$ok){ throw "后端健康检查失败，pid=$($p.Id)，日志=$out / $err" }
"OK: backend pid=$($p.Id) health=200 url=http://127.0.0.1:$BackendPort/api/health log=$out"
