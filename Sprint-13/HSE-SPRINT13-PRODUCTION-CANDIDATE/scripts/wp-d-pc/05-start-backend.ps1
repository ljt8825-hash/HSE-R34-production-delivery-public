$wt = 'F:\hse-sprint13\worktrees\wp-d-pc'
$server = Join-Path $wt 'server'
New-Item -ItemType Directory -Force -Path 'F:\hse-sprint13\tmp\wp-d' | Out-Null
$env:TMP = 'F:\hse-sprint13\tmp\wp-d'; $env:TEMP = $env:TMP
$logOut = 'F:\hse-sprint13\logs\pc-backend-out.log'
$logErr = 'F:\hse-sprint13\logs\pc-backend-err.log'
$p = Start-Process -FilePath 'node' -ArgumentList 'app.js' -WorkingDirectory $server `
  -RedirectStandardOutput $logOut -RedirectStandardError $logErr -WindowStyle Hidden -PassThru
Write-Output "backend pid=$($p.Id)"
$p.Id | Set-Content 'F:\hse-sprint13\logs\pc-backend.pid'
Start-Sleep -Seconds 6
try {
  $h = Invoke-RestMethod -Uri 'http://127.0.0.1:15833/api/health' -TimeoutSec 8
  Write-Output ('health=' + ($h | ConvertTo-Json -Compress))
} catch { Write-Output ('health ERR: ' + $_.Exception.Message) }
