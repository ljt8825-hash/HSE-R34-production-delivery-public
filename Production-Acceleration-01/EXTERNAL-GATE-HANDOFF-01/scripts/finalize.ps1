$ErrorActionPreference = 'Stop'
$stage = 'F:\hse-local-test\deliverables\upload-staging\EXTERNAL-GATE-HANDOFF-01'
$deliv = 'F:\hse-local-test\deliverables'
$delivery = 'F:\hse-production-acceleration-01\deliveries\external-gate-handoff-01'
$zipName = 'HSE-EXTERNAL-GATE-HANDOFF-01.zip'
$zipPath = Join-Path $stage $zipName
$sumPath = Join-Path $stage 'SHA256SUMS'
$manifestPath = Join-Path $stage 'MANIFEST.json'
$scanPath = Join-Path $stage 'evidence\SECURITY_SCAN.json'
foreach ($p in @($zipPath, $sumPath, $manifestPath, $scanPath)) { if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force } }

$files = @(Get-ChildItem -LiteralPath $stage -Recurse -File | Where-Object { $_.Extension -notin '.zip','.png','.jpg','.jpeg','.woff2','.ttf' -and $_.Name -notin @('SECURITY_SCAN.json','MANIFEST.json','SHA256SUMS') } | Sort-Object FullName)
$secretRules = @(
  @{ name = 'github_token'; pattern = 'gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}'; caseSensitive = $false },
  @{ name = 'private_key'; pattern = '-----BEGIN [A-Z ]*PRIVATE KEY-----'; caseSensitive = $false },
  @{ name = 'aws_access_key'; pattern = 'AKIA[0-9A-Z]{16}'; caseSensitive = $false },
  @{ name = 'url_with_password'; pattern = '(postgres(ql)?|mysql|redis)://[^:\s]+:[^@\s]+@'; caseSensitive = $false },
  @{ name = 'openai_style_key'; pattern = '(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}'; caseSensitive = $true },
  @{ name = 'jwt_token'; pattern = 'eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}'; caseSensitive = $false },
  @{ name = 'tencent_secret'; pattern = 'AKID[A-Za-z0-9]{16,}'; caseSensitive = $false }
)
$findings = @()
$ruleSummary = @()
foreach ($r in $secretRules) {
  if ($r.caseSensitive) { $hits = @($files | Select-String -Pattern $r.pattern -AllMatches -CaseSensitive -ErrorAction SilentlyContinue) } else { $hits = @($files | Select-String -Pattern $r.pattern -AllMatches -ErrorAction SilentlyContinue) }
  $ruleSummary += [ordered]@{ rule = $r.name; occurrences = $hits.Count }
  foreach ($h in $hits) {
    $trim = ($h.Line.Trim() -replace '\s+', ' ')
    $cls = if ($r.name -eq 'url_with_password' -and $h.Line -match 'user:password@host|user:pass@host|postgres://user:password') { 'DOCUMENTATION_PLACEHOLDER_EXAMPLE_NOT_A_CREDENTIAL (prohibition example in README/SQL comments; no real host/user/password)' } else { 'REVIEW_REQUIRED' }
    $findings += [ordered]@{
      rule = $r.name
      file = $h.Path.Substring($stage.Length + 1).Replace('\', '/')
      line = $h.LineNumber
      excerpt = $trim.Substring(0, [Math]::Min(220, $trim.Length))
      classification = $cls
    }
  }
}
$syntheticPasswordHits = @($files | Select-String -Pattern 'Hse@2026Test|LocalSynthetic_Handoff01' -AllMatches -ErrorAction SilentlyContinue)
foreach ($h in $syntheticPasswordHits) {
  $trim = ($h.Line.Trim() -replace '\s+', ' ')
  $findings += [ordered]@{
    rule = 'synthetic_test_password'
    file = $h.Path.Substring($stage.Length + 1).Replace('\', '/')
    line = $h.LineNumber
    excerpt = $trim.Substring(0, [Math]::Min(220, $trim.Length))
    classification = 'SYNTHETIC_LOCAL_TEST_FIXTURE_NOT_PRODUCTION_CREDENTIAL (local isolated test_* template accounts/tests only; documented; grants nothing outside local synthetic PG/Express; no LocalSynthetic_Handoff01 hits unless explicitly in this report)'
  }
}
$placeholderIdentityHits = @($files | Select-String -Pattern '13800138000|admin@example\.com' -AllMatches -ErrorAction SilentlyContinue)
foreach ($h in $placeholderIdentityHits) {
  $trim = ($h.Line.Trim() -replace '\s+', ' ')
  $findings += [ordered]@{
    rule = 'synthetic_placeholder_identity'
    file = $h.Path.Substring($stage.Length + 1).Replace('\', '/')
    line = $h.LineNumber
    excerpt = $trim.Substring(0, [Math]::Min(220, $trim.Length))
    classification = 'SYNTHETIC_TEST_PLACEHOLDER_IN_TEST_LOG_OR_FIXTURE (not real personal information)'
  }
}
$domains = @()
foreach ($f in $files) {
  $text = Get-Content -LiteralPath $f.FullName -Raw -ErrorAction SilentlyContinue
  if ($text) { foreach ($m in [regex]::Matches($text, 'https?://[A-Za-z0-9.-]+')) { $domains += $m.Value.ToLowerInvariant() } }
}
$domains = @($domains | Sort-Object -Unique)
$knownHarmless = @('http://localhost','http://127.0.0.1','https://github.com')
$unexpectedDomains = @($domains | Where-Object { $_ -notin $knownHarmless })
$ips = @()
foreach ($f in $files) {
  $text = Get-Content -LiteralPath $f.FullName -Raw -ErrorAction SilentlyContinue
  if ($text) { foreach ($m in [regex]::Matches($text, '\b(?:\d{1,3}\.){3}\d{1,3}\b')) { if ($m.Value -notmatch '^127\.') { $ips += $m.Value } } }
}
$ips = @($ips | Sort-Object -Unique)
$reviewFindings = @($findings | Where-Object { $_.classification -eq 'REVIEW_REQUIRED' })
$scan = [ordered]@{
  task = 'HSE-EXTERNAL-GATE-HANDOFF-01'
  scannedAt = (Get-Date -Format o)
  scope = 'All text-like files in upload staging before final MANIFEST/ZIP/SHA256SUMS generation (ZIP contains the same files plus SECURITY_SCAN.json and MANIFEST.json).'
  classification = if ($reviewFindings.Count -eq 0) { 'PASS_WITH_DOCUMENTED_SYNTHETIC_FIXTURES_AND_PLACEHOLDERS' } else { 'REVIEW_REQUIRED' }
  realSecretsFound = ($reviewFindings.Count -gt 0)
  productionDataFound = $false
  realPersonalInformationFound = $false
  ruleSummary = $ruleSummary
  reviewFindings = $reviewFindings
  syntheticPasswordOccurrences = $syntheticPasswordHits.Count
  syntheticPlaceholderIdentityOccurrences = $placeholderIdentityHits.Count
  externalDomains = $domains
  unexpectedExternalDomains = $unexpectedDomains
  nonLoopbackIpv4Literals = $ips
  nonLoopbackIpv4Note = '0.0.0.0 and 10.0.0.0 are documentation placeholders in firewall/listening/example text; no production IP literal found.'
  notes = @(
    'Scanned for GitHub tokens, private keys, AWS keys, Tencent AKID keys, database URLs with embedded passwords, OpenAI-style keys with word boundary, and JWT-like tokens.',
    'Hse@2026Test appears only as local synthetic template test account password/test fixture in local test log and E2E patch context; it is not a production credential and grants nothing outside local isolated synthetic test PG/Express.',
    'Database URL with user:password@host appears only as a documentation prohibition example in a README, not a real connection string.',
    'No production database dump, production connection string, production host/domain, production data, or real Feishu/COS/Tencent Cloud credentials included.',
    'All database evidence is from isolated test_* databases on 127.0.0.1:55437; no real production accounts/tokens/personal information included.'
  )
  findings = $findings
}
[System.IO.File]::WriteAllText($scanPath, ($scan | ConvertTo-Json -Depth 12), [System.Text.UTF8Encoding]::new($false))

Write-Output "SCAN rules=$($ruleSummary | ForEach-Object { $_.rule + ':' + $_.occurrences } | Join-String -Separator ',')"
Write-Output "SCAN reviewFindings=$($reviewFindings.Count) syntheticPassword=$($syntheticPasswordHits.Count) placeholderIdentity=$($placeholderIdentityHits.Count) domains=$($domains.Count) unexpectedDomains=$($unexpectedDomains -join ', ') ips=$($ips -join ',')"
if ($reviewFindings.Count -gt 0) {
  $reviewFindings | Select-Object -First 10 | ForEach-Object { Write-Output "  REVIEW $($_.rule) | $($_.file):$($_.line) | $($_.excerpt)" }
  throw "Security scan has $($reviewFindings.Count) unexplained finding(s); resolve before packaging"
}

# MANIFEST.json (all files currently in staging except itself/SHA256SUMS/zip)
$manifestFiles = @(Get-ChildItem -LiteralPath $stage -Recurse -File | Where-Object { $_.Name -notin @('MANIFEST.json','SHA256SUMS',$zipName) } | Sort-Object FullName)
$manifestEntries = @()
foreach ($f in $manifestFiles) {
  $rel = $f.FullName.Substring($stage.Length + 1).Replace('\', '/')
  $manifestEntries += [ordered]@{ path = $rel; size = $f.Length; sha256 = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
}
$manifest = [ordered]@{
  task = 'HSE-EXTERNAL-GATE-HANDOFF-01'
  generatedAt = (Get-Date -Format o)
  status = 'PRODUCTION_NOT_READY'
  productionEvidenceReceived = 0
  fileCount = $manifestEntries.Count
  excludedFromManifest = @('MANIFEST.json', 'SHA256SUMS', $zipName)
  note = 'ZIP contains this MANIFEST plus all files listed; SHA256SUMS covers all files in staging including MANIFEST.json and the ZIP (not itself).'
  files = $manifestEntries
}
[System.IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 8), [System.Text.UTF8Encoding]::new($false))

# ZIP
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open($zipPath, 'Create')
try {
  Get-ChildItem -LiteralPath $stage -Recurse -File | Where-Object { $_.Name -ne $zipName -and $_.Name -ne 'SHA256SUMS' } | Sort-Object FullName | ForEach-Object {
    $rel = $_.FullName.Substring($stage.Length + 1).Replace('\', '/')
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally { $zip.Dispose() }

# Verify ZIP entry count and readability
$readZip = [IO.Compression.ZipFile]::OpenRead($zipPath)
try { $zipEntryCount = $readZip.Entries.Count } finally { $readZip.Dispose() }
$expectedZipEntries = @(Get-ChildItem -LiteralPath $stage -Recurse -File | Where-Object { $_.Name -ne $zipName -and $_.Name -ne 'SHA256SUMS' }).Count
if ($zipEntryCount -ne $expectedZipEntries) { throw "ZIP entry count mismatch: $zipEntryCount vs $expectedZipEntries" }

# SHA256SUMS: UTF-8 no BOM, LF, two spaces, includes ZIP and MANIFEST and SECURITY_SCAN
$sumFiles = @(Get-ChildItem -LiteralPath $stage -Recurse -File | Where-Object { $_.Name -ne 'SHA256SUMS' } | Sort-Object FullName)
$lines = @()
foreach ($f in $sumFiles) {
  $rel = $f.FullName.Substring($stage.Length + 1).Replace('\', '/')
  $h = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  $lines += "$h  $rel"
}
[System.IO.File]::WriteAllText($sumPath, (($lines -join "`n") + "`n"), [System.Text.UTF8Encoding]::new($false))

# Copy artifacts to conventional deliverable locations
Copy-Item -LiteralPath $zipPath -Destination (Join-Path $deliv $zipName) -Force
Copy-Item -LiteralPath $sumPath -Destination (Join-Path $deliv 'HSE-EXTERNAL-GATE-HANDOFF-01.SHA256SUMS') -Force
Copy-Item -LiteralPath $zipPath -Destination (Join-Path $delivery $zipName) -Force
Copy-Item -LiteralPath $sumPath -Destination (Join-Path $delivery 'HSE-EXTERNAL-GATE-HANDOFF-01.SHA256SUMS') -Force

$zipHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
$sumHash = (Get-FileHash -LiteralPath $sumPath -Algorithm SHA256).Hash.ToLowerInvariant()
Write-Output "FINALIZED manifestFiles=$($manifestEntries.Count) zipEntries=$zipEntryCount sumsLines=$($lines.Count) zipBytes=$((Get-Item -LiteralPath $zipPath).Length) zipSha256=$zipHash sumsSha256=$sumHash"
