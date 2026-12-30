$env:TMP='F:\hse-sprint13-fix01\tmp\wp-e'; $env:TEMP=$env:TMP
$wt = 'F:\hse-sprint13-fix01\worktrees\wp-e-pc'
$server = Join-Path $wt 'server'
$logOut = 'F:\hse-sprint13-fix01\logs\wp-e-backend-out.log'
$logErr = 'F:\hse-sprint13-fix01\logs\wp-e-backend-err.log'
Remove-Item $logOut,$logErr -ErrorAction SilentlyContinue
$p = Start-Process -FilePath 'node' -ArgumentList 'app.js' -WorkingDirectory $server `
  -RedirectStandardOutput $logOut -RedirectStandardError $logErr -WindowStyle Hidden -PassThru
Write-Output "backend pid=$($p.Id)"
$p.Id | Set-Content 'F:\hse-sprint13-fix01\logs\wp-e-backend.pid'
Start-Sleep -Seconds 7
try {
  $h = Invoke-RestMethod -Uri 'http://127.0.0.1:15843/api/health' -TimeoutSec 8
  Write-Output ('health=' + ($h | ConvertTo-Json -Compress))
} catch { Write-Output ('health ERR: ' + $_.Exception.Message) }
