$ErrorActionPreference = 'Continue'
$candidate = 'F:\hse-production-acceleration-01\worktrees\candidate'
$ev   = 'F:\hse-production-acceleration-01\evidence\wp-e\logs'
$vben = (Get-ChildItem $candidate -Directory | Where-Object { $_.Name -like '*vben*' } | Select-Object -First 1).FullName
$log  = Join-Path $ev '06-build-naive.log'
New-Item -ItemType Directory -Force -Path $ev | Out-Null
$tmp = 'F:\hse-production-acceleration-01\isolated\tmp\vben'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$env:TEMP = $tmp; $env:TMP = $tmp; $env:TMPDIR = $tmp

Set-Location $vben
"START $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')" | Out-File $log -Encoding UTF8
"vben root: $vben" | Out-File $log -Append -Encoding UTF8
"cmd: scripts/build-prod.ps1 (apps/web-naive vite build --mode production)" | Out-File $log -Append -Encoding UTF8
$start = Get-Date

& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $vben 'scripts\build-prod.ps1') 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
$code = $LASTEXITCODE

"END $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')" | Out-File $log -Append -Encoding UTF8
"ELAPSED_SECONDS: $([math]::Round(((Get-Date)-$start).TotalSeconds,1))" | Out-File $log -Append -Encoding UTF8
"BUILD_EXIT_CODE: $code" | Out-File $log -Append -Encoding UTF8
"EXIT_MARKER_CODE=$code" | Out-File (Join-Path $ev '06-build-naive.exit') -Encoding UTF8
