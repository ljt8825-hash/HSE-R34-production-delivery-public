$wt = 'F:\hse-sprint13\worktrees\wp-d-pc'
$vben = (Get-ChildItem $wt -Directory | Where-Object { $_.Name -like '*vben*' } | Select-Object -First 1).FullName
$naive = Join-Path $vben 'apps\web-naive'
New-Item -ItemType Directory -Force -Path 'F:\hse-sprint13\tmp\wp-d' | Out-Null
$env:TMP = 'F:\hse-sprint13\tmp\wp-d'; $env:TEMP = $env:TMP
$env:VITE_GLOB_API_URL = '/api'
$env:VITE_APP_TITLE = 'HSE安全管理系统'
$env:VITE_PROXY_TARGET = 'http://127.0.0.1:15833'
$env:VITE_UPLOADS_PROXY_TARGET = 'http://127.0.0.1:15833'
$env:VITE_DEV_USERNAME = '__auto_login_disabled__'
$vite = Join-Path $vben 'node_modules\vite\bin\vite.js'
$logOut = 'F:\hse-sprint13\logs\pc-frontend-out.log'
$logErr = 'F:\hse-sprint13\logs\pc-frontend-err.log'
$p = Start-Process -FilePath 'node' -ArgumentList @($vite, '--mode', 'development', '--port', '5191', '--strictPort', '--host', '127.0.0.1') `
  -WorkingDirectory $naive -RedirectStandardOutput $logOut -RedirectStandardError $logErr -WindowStyle Hidden -PassThru
Write-Output "frontend pid=$($p.Id)"
$p.Id | Set-Content 'F:\hse-sprint13\logs\pc-frontend.pid'
Start-Sleep -Seconds 8
try {
  $r = Invoke-WebRequest -Uri 'http://127.0.0.1:5191/' -TimeoutSec 10 -SkipHttpErrorCheck
  Write-Output ("frontend http=" + $r.StatusCode)
} catch { Write-Output ('frontend ERR: ' + $_.Exception.Message) }
