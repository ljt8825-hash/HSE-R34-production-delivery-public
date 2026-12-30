# WP-B FIX03 隔离 Express 启动器（端口 15861，PG 55435 / test_hse_fix03_wpb）
# 仅本隔离实例；不连接 5432/55432/55433/55434/腾讯云。测试完由调用方回收。
$ErrorActionPreference = 'Stop'
$ServerDir = 'F:\hse-sprint13-fix03-gate\worktrees\wp-b\server'

$env:NODE_ENV = 'development'
$env:PORT = '15861'
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '55435'
$env:DB_USER = 'postgres'
$env:DB_NAME = 'test_hse_fix03_wpb'
$env:DB_DATABASE = 'test_hse_fix03_wpb'
$env:DB_PASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:POSTGRES_PASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:JWT_SECRET = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:JWT_REFRESH_SECRET = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:CORS_ORIGINS = 'http://127.0.0.1:15861'
# 显式关闭内嵌 outbox / 飞书 / WPS 调度器（隔离验证不写外部/消息表）
$env:HSE_ENABLE_IN_PROCESS_OUTBOX = 'false'

Set-Location $ServerDir
node app.js
