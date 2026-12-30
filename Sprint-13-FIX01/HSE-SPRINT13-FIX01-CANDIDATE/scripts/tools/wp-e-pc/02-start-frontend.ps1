$env:TMP='F:\hse-sprint13-fix01\tmp\wp-e'; $env:TEMP=$env:TMP
$wt = 'F:\hse-sprint13-fix01\worktrees\wp-e-pc'
$vben = Join-Path $wt '安全看板vben'
$naive = Join-Path $vben 'apps\web-naive'
$env:VITE_GLOB_API_URL = '/api'
$env:VITE_APP_TITLE = 'HSE安全管理系统'
$env:VITE_PROXY_TARGET = 'http://127.0.0.1:15843'
$env:VITE_UPLOADS_PROXY_TARGET = 'http://127.0.0.1:15843'
$env:VITE_DEV_USERNAME = '__auto_login_disabled__'
$vite = Join-Path $vben 'node_modules\vite\bin\vite.js'
$logOut = 'F:\hse-sprint13-fix01\logs\wp-e-frontend-out.log'
$logErr = 'F:\hse-sprint13-fix01\logs\wp-e-frontend-err.log'
Remove-Item $logOut,$logErr -ErrorAction SilentlyContinue
$p = Start-Process -FilePath 'node' -ArgumentList @($vite, '--mode', 'development', '--port', '5193', '--strictPort', '--host', '127.0.0.1') `
  -WorkingDirectory $naive -RedirectStandardOutput $logOut -RedirectStandardError $logErr -WindowStyle Hidden -PassThru
Write-Output "frontend pid=$($p.Id)"
$p.Id | Set-Content 'F:\hse-sprint13-fix01\logs\wp-e-frontend.pid'
Start-Sleep -Seconds 9
try {
  $r = Invoke-WebRequest -Uri 'http://127.0.0.1:5193/' -TimeoutSec 10 -SkipHttpErrorCheck
  Write-Output ("frontend http=" + $r.StatusCode)
} catch { Write-Output ('frontend ERR: ' + $_.Exception.Message) }
