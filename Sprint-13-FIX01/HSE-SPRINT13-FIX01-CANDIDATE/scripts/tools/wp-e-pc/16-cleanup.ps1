# WP-E cleanup: stop only the Express / Vite / Chrome processes started for this worktree, verify release.
$log = 'F:\hse-sprint13-fix01\logs\wp-e-cleanup.log'
function Say($m) { $m | Tee-Object -FilePath $log -Append }
$pids = @{ backend = 32544; frontend = 32856; chrome = 40964 }
$before = @{}
foreach ($k in $pids.Keys) {
  $proc = Get-Process -Id $pids[$k] -ErrorAction SilentlyContinue
  $before[$k] = [bool]$proc
  Say ("$k pid=$($pids[$k]) alive_before=$([bool]$proc)")
}
foreach ($k in $pids.Keys) {
  try { Stop-Process -Id $pids[$k] -Force -ErrorAction Stop; Say "stopped $k pid=$($pids[$k])" }
  catch { Say "stop $k : $($_.Exception.Message)" }
}
Start-Sleep -Seconds 4
$after = @{}
foreach ($k in $pids.Keys) { $after[$k] = [bool](Get-Process -Id $pids[$k] -ErrorAction SilentlyContinue) }
$ports = 15843, 5193, 9343
foreach ($p in $ports) {
  $c = Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue
  Say ("port $p listening_after=$([bool]$c)")
}
Say ("after: " + ($after | ConvertTo-Json -Compress))
