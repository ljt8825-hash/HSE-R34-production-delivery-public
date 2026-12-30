$ErrorActionPreference = 'Continue'
$server = 'F:\hse-production-acceleration-01\worktrees\candidate\server'
$ev     = 'F:\hse-production-acceleration-01\evidence\wp-e\logs'
$log    = Join-Path $ev '02-jest-full-run.log'
New-Item -ItemType Directory -Force -Path $ev | Out-Null

# Redirect temp to F: to protect C: (C: free ~1.6GB)
$tmp = 'F:\hse-production-acceleration-01\isolated\tmp\jest'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$env:TEMP = $tmp
$env:TMP  = $tmp
$env:TMPDIR = $tmp
$env:NODE_ENV = 'test'

Set-Location $server
$start = Get-Date
"START $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')" | Out-File $log -Encoding UTF8
"cmd: npm test -- --runInBand" | Out-File $log -Append -Encoding UTF8
"node: $(node -v) npm: $(npm -v)" | Out-File $log -Append -Encoding UTF8

& npm test -- --runInBand 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
$code = $LASTEXITCODE

$end = Get-Date
"END $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')" | Out-File $log -Append -Encoding UTF8
"ELAPSED_SECONDS: $([math]::Round(($end-$start).TotalSeconds,1))" | Out-File $log -Append -Encoding UTF8
"JEST_EXIT_CODE: $code" | Out-File $log -Append -Encoding UTF8
"EXIT_MARKER_CODE=$code" | Out-File (Join-Path $ev '02-jest-full-run.exit') -Encoding UTF8
