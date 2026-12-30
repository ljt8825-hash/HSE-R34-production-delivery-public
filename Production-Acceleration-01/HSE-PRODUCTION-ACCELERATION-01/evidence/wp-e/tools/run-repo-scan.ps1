$ErrorActionPreference = 'Continue'
$candidate = 'F:\hse-production-acceleration-01\worktrees\candidate'
$ev   = 'F:\hse-production-acceleration-01\evidence\wp-e\logs'
$root = (Get-ChildItem $candidate -Directory | Where-Object { $_.Name -like '*vben*' } | Select-Object -First 1).FullName
$server = Join-Path $candidate 'server'

$out    = Join-Path $ev '07-repo-secret-scan.txt'
$report = Join-Path $ev '07-repo-secret-scan.json'
$start = Get-Date
"START $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')" | Out-File $out -Encoding UTF8
"cmd: node deploy/ci/secret-scan.mjs --workspace $candidate" | Out-File $out -Append -Encoding UTF8

Push-Location $candidate
& node "deploy\ci\secret-scan.mjs" --workspace $candidate --out $out --report $report 2>&1 | Tee-Object -FilePath $out -Append | Out-Null
$code = $LASTEXITCODE
Pop-Location

"EXIT_MARKER_CODE=$code" | Out-File (Join-Path $ev '07-repo-secret-scan.exit') -Encoding UTF8
"ELAPSED_SECONDS: $([math]::Round(((Get-Date)-$start).TotalSeconds,1))" | Out-File $out -Append -Encoding UTF8

# Summarize findings count by file
if (Test-Path $report) {
  $json = Get-Content $report -Raw | ConvertFrom-Json
  "FINDINGS_COUNT=$($json.findings.Count)" | Out-File (Join-Path $ev '07-repo-secret-count.txt') -Encoding UTF8
}
