param(
  [Parameter(Mandatory=$true)][string]$Release,
  [Parameter(Mandatory=$true)][int]$Port,
  [Parameter(Mandatory=$true)][string]$DbName,
  [int]$DbPort = 55432,
  [string]$Worktree = 'F:\hse-sprint13-fix01\worktrees\wp-f-runtime',
  [string]$EvidDir = 'F:\hse-sprint13-fix01\evidence\wp-f-runtime\app',
  [string]$LogDir = 'F:\hse-sprint13-fix01\logs\wp-f'
)
# 启动隔离原生 Node 服务（sprint11 发布门禁探针），写 pid / stdout / stderr。
# 失败关闭场景：DbName 传不存在库名，或 DbPort 传拒绝连接端口。
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $EvidDir | Out-Null
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

$probe = Join-Path $Worktree 'deploy\tests\sprint11\app-release-launch.cjs'
$stdout = Join-Path $EvidDir ("{0}.stdout.log" -f $Release)
$stderr = Join-Path $EvidDir ("{0}.stderr.log" -f $Release)
$pidFile = Join-Path $EvidDir ("{0}.pid" -f $Release)

$argList = @($probe, "--release", $Release, "--port", $Port, "--db-name", $DbName, "--db-port", $DbPort, "--worktree", $Worktree)

$p = Start-Process -FilePath 'node' -ArgumentList $argList -WorkingDirectory $Worktree `
  -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru -WindowStyle Hidden
$p.Id | Out-File -Encoding ascii $pidFile
Write-Host ("pid={0} port={1} release={2} db={3} dbport={4} stdout={5} stderr={6}" -f $p.Id, $Port, $Release, $DbName, $DbPort, $stdout, $stderr)
