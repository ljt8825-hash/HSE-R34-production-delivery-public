# WP-E UI-flow follow-up cleanup: stop only this round's Express / Vite / Chrome; verify release.
$log = 'F:\hse-sprint13-fix01\logs\wp-e-ui-flow-cleanup.log'
function Say($m) { $m | Tee-Object -FilePath $log -Append }
$pids = @{ backend = 12296; frontend = 20400; chrome = 49492 }
foreach ($k in $pids.Keys) {
  $alive = [bool](Get-Process -Id $pids[$k] -ErrorAction SilentlyContinue)
  Say ("$k pid=$($pids[$k]) alive_before=$alive")
  if ($alive) { Stop-Process -Id $pids[$k] -Force -ErrorAction SilentlyContinue; Say "stopped $k" }
}
Start-Sleep 5
foreach ($k in $pids.Keys) {
  $after = [bool](Get-Process -Id $pids[$k] -ErrorAction SilentlyContinue)
  Say ("$k alive_after=$after")
}
foreach ($p in 15843, 5193, 9343) {
  $c = Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue
  Say ("port $p listening_after=$([bool]$c)")
}
