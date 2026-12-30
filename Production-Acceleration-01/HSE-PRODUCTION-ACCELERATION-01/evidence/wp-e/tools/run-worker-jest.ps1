$ErrorActionPreference = 'Continue'
$server = 'F:\hse-production-acceleration-01\worktrees\candidate\server'
$ev     = 'F:\hse-production-acceleration-01\evidence\wp-e\logs'
$log    = Join-Path $ev '03-worker-jest.log'
New-Item -ItemType Directory -Force -Path $ev | Out-Null
$tmp = 'F:\hse-production-acceleration-01\isolated\tmp\jest'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$env:TEMP = $tmp; $env:TMP = $tmp; $env:TMPDIR = $tmp; $env:NODE_ENV = 'test'
Set-Location $server

$patterns = @(
  'wp-a-worker-health',
  'r03-outbox-worker',
  'r03-closure-outbox-sync',
  'r04-t0b-pkg1-outbox-tx',
  'r04-t0b-pkg2-admin-app',
  'r04-t0b-pkg2-worker-di'
)
$start = Get-Date
"START $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')" | Out-File $log -Encoding UTF8
"cmd: npx jest --runInBand --runTestsByPath $(($patterns | ForEach-Object { "__tests__/$_" }) -join ' ')" | Out-File $log -Append -Encoding UTF8

$paths = $patterns | ForEach-Object {
  Get-ChildItem '__tests__' -Recurse -Filter "$_.*.test.js" | Select-Object -ExpandProperty FullName
} | Sort-Object -Unique
$paths | Out-File (Join-Path $ev '03-worker-paths.txt') -Encoding UTF8

& npx jest --runInBand --runTestsByPath @paths 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
$code = $LASTEXITCODE
"END $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')" | Out-File $log -Append -Encoding UTF8
"ELAPSED_SECONDS: $([math]::Round(((Get-Date)-$start).TotalSeconds,1))" | Out-File $log -Append -Encoding UTF8
"WORKER_JEST_EXIT_CODE: $code" | Out-File $log -Append -Encoding UTF8
"EXIT_MARKER_CODE=$code" | Out-File (Join-Path $ev '03-worker-jest.exit') -Encoding UTF8
