# Sprint-11 WP-D 本地隔离 Express 启动器（仅合成数据 / 隔离库 test_hse_sprint11_iso / 端口 15813）
$ErrorActionPreference = 'Stop'

$env:NODE_ENV            = 'development'
$env:PORT                = '15813'
$env:DB_HOST             = '127.0.0.1'
$env:DB_PORT             = '55432'
$env:DB_USER             = 'postgres'
$env:DB_NAME             = 'test_hse_sprint11_iso'
$env:DB_DATABASE         = 'test_hse_sprint11_iso'
$env:DB_PASSWORD         = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:POSTGRES_PASSWORD   = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:JWT_SECRET          = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:JWT_REFRESH_SECRET  = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:DATA_ENCRYPTION_KEY = '1f3c9a7b5d2e4f60813a59c7be0d2468f1a3c5e7902b4d68f1a3c5e7902b4d6'
$env:CORS_ORIGINS        = 'http://localhost:15813,http://127.0.0.1:15813'
$env:FEISHU_SYNC_ENABLED              = 'false'
$env:OUTBOX_IN_PROCESS_WORKER_ENABLED = 'false'
$env:WPS_GRID_SYNC                    = 'false'
$env:WPS_GRID_DATA_SOURCE             = 'false'

$ev = 'F:\hse-sprint11\evidence\wp-d-org-miniprogram'
Set-Location 'F:\hse-sprint11\worktrees\wp-d-org-miniprogram\server'
Start-Process -FilePath 'node' -ArgumentList 'app.js' -WorkingDirectory (Get-Location) `
  -RedirectStandardOutput "$ev\express-out.log" -RedirectStandardError "$ev\express-err.log" `
  -NoNewWindow -PassThru | Select-Object Id
