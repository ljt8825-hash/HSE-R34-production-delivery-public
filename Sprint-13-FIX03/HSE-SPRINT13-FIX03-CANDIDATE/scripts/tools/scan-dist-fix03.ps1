$ErrorActionPreference = 'Stop'
$dist = 'F:\hse-sprint13-fix03-gate\worktrees\candidate\安全看板vben\apps\web-naive\dist'
$ev = 'F:\hse-sprint13-fix03-gate\evidence\organizer'
New-Item -ItemType Directory -Force -Path $ev | Out-Null
$patterns = @(
  @{ name = 'admin123'; rx = 'admin123' },
  @{ name = 'admin1234'; rx = 'admin1234' },
  @{ name = 'local-15843'; rx = '127\.0\.0\.1:15843|localhost:15843' },
  @{ name = 'local-5193'; rx = '127\.0\.0\.1:5193|localhost:5193' },
  @{ name = 'port-15843'; rx = '15843' },
  @{ name = 'port-5193'; rx = '5193' },
  @{ name = 'http-localhost'; rx = 'http://localhost' },
  @{ name = 'fix03-iso-ports'; rx = '127\.0\.0\.1:(15861|15865|55435)|localhost:(15861|15865|55435)' }
)
$files = Get-ChildItem $dist -Recurse -File | Where-Object { $_.Extension -in '.js','.css','.html','.mjs','.json' }
$summary = [ordered]@{ scannedFiles = $files.Count; scannedBytes = ($files | Measure-Object Length -Sum).Sum; hits = @() }
foreach ($p in $patterns) {
  $matches = @()
  foreach ($f in $files) {
    $m = Select-String -Path $f.FullName -Pattern $p.rx -AllMatches -ErrorAction SilentlyContinue
    if ($m) {
      foreach ($line in $m) {
        $matches += [ordered]@{ file = $f.FullName.Substring($dist.Length + 1); line = $line.LineNumber; match = $line.Matches[0].Value }
      }
    }
  }
  $summary.hits += [ordered]@{ pattern = $p.name; count = $matches.Count; samples = $matches | Select-Object -First 10 }
}
$summary | ConvertTo-Json -Depth 6 | Set-Content "$ev\dist-secret-scan.json" -Encoding UTF8
$summary.hits | ForEach-Object { "{0}: {1}" -f $_.pattern, $_.count }