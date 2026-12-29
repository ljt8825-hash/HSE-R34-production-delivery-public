$vben = (Get-ChildItem 'F:\hse-sprint13\worktrees\wp-d-pc' -Directory | Where-Object { $_.Name -like '*vben*' } | Select-Object -First 1).FullName
$env:TEMP = 'F:\hse-sprint13\.tmp'
$env:TMP = 'F:\hse-sprint13\.tmp'
$env:PNPM_HOME = 'F:\hse-sprint13\.pnpm-home'
$env:npm_config_cache = 'F:\hse-sprint13\.tmp\npm-cache'
$env:NODE_OPTIONS = '--max-old-space-size=8192'
$log = 'F:\hse-sprint13\logs\pc-build-naive.log'
Push-Location $vben
pnpm run build:naive *> $log
$code = $LASTEXITCODE
Pop-Location
Write-Output "build exit=$code"
Get-Content $log -Tail 25
