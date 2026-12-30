# FIX03 organizer HTTP smoke: isolated Express (candidate) @15865 against test_hse_fix03_wpb @55435
$ErrorActionPreference = 'Stop'
$ServerDir = 'F:\hse-sprint13-fix03-gate\worktrees\candidate\server'

$env:NODE_ENV = 'development'
$env:PORT = '15865'
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '55435'
$env:DB_USER = 'postgres'
$env:DB_NAME = 'test_hse_fix03_wpb'
$env:DB_DATABASE = 'test_hse_fix03_wpb'
$env:DB_PASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:POSTGRES_PASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:JWT_SECRET = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:JWT_REFRESH_SECRET = '[REDACTED_SYNTHETIC_TEST_VALUE]'
$env:CORS_ORIGINS = 'http://127.0.0.1:15865'
$env:HSE_ENABLE_IN_PROCESS_OUTBOX = 'false'
# 显式关闭自动考核开关（默认关闭；用空串验证非严格 true 口径）
$env:HSE_AUTO_ASSESSMENT_ENABLED = ''

Set-Location $ServerDir
node app.js