$env:TMP='F:\hse-sprint13-fix01\tmp\wp-e'; $env:TEMP=$env:TMP
$env:PNPM_HOME='F:\hse-sprint13-fix01\.pnpm-home'
$env:VITE_DEV_USERNAME = '__auto_login_disabled__'
$wt = 'F:\hse-sprint13-fix01\worktrees\wp-e-pc'
$vben = Join-Path $wt '安全看板vben'
Push-Location $vben
pnpm run build:naive *> 'F:\hse-sprint13-fix01\logs\wp-e-build-naive.log'
$code = $LASTEXITCODE
Pop-Location
Write-Output "build exit=$code"
