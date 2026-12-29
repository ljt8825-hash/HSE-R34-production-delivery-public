$vben = (Get-ChildItem 'F:\hse-sprint13\worktrees\wp-d-pc' -Directory | Where-Object { $_.Name -like '*vben*' } | Select-Object -First 1).FullName
$env:TEMP = 'F:\hse-sprint13\.tmp'
$env:TMP = 'F:\hse-sprint13\.tmp'
$env:PNPM_HOME = 'F:\hse-sprint13\.pnpm-home'
$env:npm_config_cache = 'F:\hse-sprint13\.tmp\npm-cache'
$log = 'F:\hse-sprint13\logs\pc-pnpm-install.log'
Push-Location $vben
pnpm install --frozen-lockfile --offline *> $log
$code = $LASTEXITCODE
Pop-Location
Write-Output "install exit=$code"
Get-Content $log -Tail 15
