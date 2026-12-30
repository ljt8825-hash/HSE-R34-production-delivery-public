# WP-D FIX01 本地隔离 Express 启动器（合成数据 / 隔离库 test_hse_fix01_perm / 端口 15842）
$ErrorActionPreference = 'Stop'

$env:NODE_ENV            = 'development'
$env:PORT                = '15842'
$env:DB_HOST             = '127.0.0.1'
$env:DB_PORT             = '55432'
$env:DB_USER             = 'postgres'
$env:DB_NAME             = 'test_hse_fix01_perm'
$env:DB_DATABASE         = 'test_hse_fix01_perm'
$env:DB_PASSWORD         = 'synthetic-local-test-only-password-001'
$env:POSTGRES_PASSWORD   = 'synthetic-local-test-only-password-001'
$env:JWT_SECRET          = '04940c609cb42b8e077530375027e102f154e807e4a8cd7ae4bb2e8e3f91a48661b114a25556c60b051cc8f3d5861b748ca33b14d90a540afd306848837925ba'
$env:JWT_REFRESH_SECRET  = '2a016928603d1728b681d4fc2cf75884603ea5517485c4627a5f9834758dab38598733302dac6374a9afcfff0426ef9283719d2b8017424b46ab01b40bd3bad6'
$env:DATA_ENCRYPTION_KEY = '1f3c9a7b5d2e4f60813a59c7be0d2468f1a3c5e7902b4d68f1a3c5e7902b4d6'
$env:CORS_ORIGINS        = 'http://localhost:15842,http://127.0.0.1:15842'
$env:FEISHU_SYNC_ENABLED              = 'false'
$env:OUTBOX_IN_PROCESS_WORKER_ENABLED = 'false'
$env:WPS_GRID_SYNC                    = 'false'
$env:WPS_GRID_DATA_SOURCE             = 'false'

$ev = 'F:\hse-sprint13-fix01\evidence\wp-d-permissions'
$logDir = 'F:\hse-sprint13-fix01\logs\wp-d'
New-Item -ItemType Directory -Force -Path $ev, $logDir | Out-Null
Set-Location 'F:\hse-sprint13-fix01\worktrees\wp-d-permissions\server'
$p = Start-Process -FilePath 'node' -ArgumentList 'app.js' -WorkingDirectory (Get-Location) `
  -RedirectStandardOutput "$logDir\express-out.log" -RedirectStandardError "$logDir\express-err.log" `
  -NoNewWindow -PassThru
$p.Id | Out-File -Encoding ascii (Join-Path $ev 'express.pid')
Write-Host "Express PID=$($p.Id) PORT=15842 DB=test_hse_fix01_perm"
