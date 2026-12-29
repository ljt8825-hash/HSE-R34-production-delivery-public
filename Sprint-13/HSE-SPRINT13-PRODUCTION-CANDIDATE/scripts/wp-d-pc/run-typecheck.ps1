param([string]$Tag = 'pre')
$wt = 'F:\hse-sprint13\worktrees\wp-d-pc'
$vben = (Get-ChildItem $wt -Directory | Where-Object { $_.Name -like '*vben*' } | Select-Object -First 1).FullName
$log = "F:\hse-sprint13\logs\pc-typecheck-$Tag.log"
Push-Location $vben
$env:PNPM_HOME = 'F:\hse-sprint13\.pnpm-home'
New-Item -ItemType Directory -Force -Path $env:PNPM_HOME | Out-Null
pnpm --dir apps/web-naive run typecheck *> $log
$code = $LASTEXITCODE
Pop-Location
Write-Output "vben=$vben"
Write-Output "typecheck exit=$code log=$log"
$errors = Select-String -Path $log -Pattern 'error TS'
Write-Output ("error-lines=" + $errors.Count)
