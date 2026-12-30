#Requires -Version 7.0
# 停止由 03/04 启动的本机隔离进程（只停止 pid 文件中记录的进程）。
. "$PSScriptRoot\_common.ps1"
foreach($name in 'worker.pid','backend.pid'){
  $f=Join-Path $Paths.Logs $name
  if(Test-Path $f){ $id=[int](Get-Content $f); $p=Get-Process -Id $id -ErrorAction SilentlyContinue; if($p){ Stop-Process -Id $id -Force; "stopped $name pid=$id" } }
}
