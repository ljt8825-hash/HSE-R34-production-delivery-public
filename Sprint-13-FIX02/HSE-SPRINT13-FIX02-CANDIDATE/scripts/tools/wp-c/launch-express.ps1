# WP-C FIX02 隔离 Express 启动器（端口 15854，PG 55434 / test_hse_fix02_wpc）
# 仅本隔离实例；不连接 5432/55432/55433/腾讯云。测试完由 stop-express.ps1 回收。
$ErrorActionPreference = 'Stop'
$ServerDir = 'F:\hse-sprint13-fix02-gate\worktrees\wp-c\server'

$env:NODE_ENV = 'development'
$env:PORT = '15854'
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '55434'
$env:DB_USER = 'postgres'
$env:DB_NAME = 'test_hse_fix02_wpc'
$env:DB_DATABASE = 'test_hse_fix02_wpc'
$env:DB_PASSWORD = 'af068cc3a01e40fba9a526f6976eabb9c00ee9a92c002afe'
$env:POSTGRES_PASSWORD = 'af068cc3a01e40fba9a526f6976eabb9c00ee9a92c002afe'
$env:JWT_SECRET = '2051f18ea96e0bb0ec18efe92ca578b178097f1acfe7b3139f64318c3cc732329d9019e16b26047dd160e251ffc1c6f9'
$env:JWT_REFRESH_SECRET = '6e722ab3686bf7cc53b85d1b3414b06f2c8ef8c8667fcff74a2f55ea64abf5e46fbbe3174b60fd69b4841af0e6d1f962'
$env:CORS_ORIGINS = 'http://127.0.0.1:15854'
# 显式关闭内嵌 outbox / 飞书 / WPS 调度器（隔离验证不写外部/消息表）
$env:HSE_ENABLE_IN_PROCESS_OUTBOX = 'false'

Set-Location $ServerDir
node app.js
