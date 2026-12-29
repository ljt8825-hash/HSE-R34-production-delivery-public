# Sprint-13 WP-E 本地隔离 Express 启动器（合成数据 / 隔离库 test_hse_sprint13_iso / 端口 15834）
$ErrorActionPreference = 'Stop'

$env:NODE_ENV            = 'development'
$env:PORT                = '15834'
$env:DB_HOST             = '127.0.0.1'
$env:DB_PORT             = '55432'
$env:DB_USER             = 'postgres'
$env:DB_NAME             = 'test_hse_sprint13_iso'
$env:DB_DATABASE         = 'test_hse_sprint13_iso'
$env:DB_PASSWORD         = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:POSTGRES_PASSWORD    = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:JWT_SECRET          = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:JWT_REFRESH_SECRET  = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:DATA_ENCRYPTION_KEY = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:CORS_ORIGINS        = 'http://localhost:15834,http://127.0.0.1:15834'
$env:FEISHU_SYNC_ENABLED              = 'false'
$env:OUTBOX_IN_PROCESS_WORKER_ENABLED = 'false'
$env:WPS_GRID_SYNC                    = 'false'
$env:WPS_GRID_DATA_SOURCE             = 'false'

$ev = 'F:\hse-sprint13\evidence\wp-e-isolation'
Set-Location 'F:\hse-sprint13\worktrees\wp-e-isolation\server'
$p = Start-Process -FilePath 'node' -ArgumentList 'app.js' -WorkingDirectory (Get-Location) `
  -RedirectStandardOutput "$ev\express-out.log" -RedirectStandardError "$ev\express-err.log" `
  -NoNewWindow -PassThru
$p.Id | Out-File -Encoding ascii (Join-Path $ev 'express.pid')
Write-Host "Express PID=$($p.Id) PORT=15834 DB=test_hse_sprint13_iso"
